// Investment math. Pure functions (no database, no network) so every formula
// can be tested against its exact mathematical result.
// All projections are ESTIMATES based on the inputs given, not guarantees.

const r6 = (n: number) => Math.round(n * 1e6) / 1e6
const r8 = (n: number) => Math.round(n * 1e8) / 1e8
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

// ---------------------------------------------------------------- positions

export interface Trade {
  type: "buy" | "sell"
  quantity: number
  price: number
  date: Date | string
}

export interface Replay {
  quantity: number
  avgPrice: number // weighted average cost of the units still held
  costBasis: number // quantity * avgPrice
  realizedPnL: number // profit/loss already realized by sales
  soldCost: number // cost basis of the units sold
  totalBought: number // sum of all purchases
  events: { date: Date; costDelta: number }[] // change in invested cost over time
  error?: { index: number; reason: "sell_exceeds_position" }
}

// Rebuilds a position from its full history (oldest first; buys before sells on
// the same day). A sale does not change the average price of what remains.
export function replayTrades(trades: Trade[]): Replay {
  const sorted = trades
    .map((t, i) => ({ ...t, d: new Date(t.date), i }))
    .sort((a, b) => +a.d - +b.d || (a.type === b.type ? a.i - b.i : a.type === "buy" ? -1 : 1))

  let qty = 0
  let avg = 0
  let realized = 0
  let soldCost = 0
  let bought = 0
  const events: Replay["events"] = []

  for (let k = 0; k < sorted.length; k++) {
    const t = sorted[k]
    if (t.type === "buy") {
      const cost = t.quantity * t.price
      avg = qty + t.quantity > 0 ? (qty * avg + cost) / (qty + t.quantity) : 0
      qty = r8(qty + t.quantity)
      bought += cost
      events.push({ date: t.d, costDelta: cost })
    } else {
      if (t.quantity > qty + 1e-9) {
        return { quantity: qty, avgPrice: r6(avg), costBasis: qty * avg, realizedPnL: realized, soldCost, totalBought: bought, events, error: { index: t.i, reason: "sell_exceeds_position" } }
      }
      realized += (t.price - avg) * t.quantity
      soldCost += avg * t.quantity
      events.push({ date: t.d, costDelta: -(avg * t.quantity) })
      qty = r8(qty - t.quantity)
      if (qty <= 1e-9) { qty = 0; avg = 0 }
    }
  }
  return { quantity: qty, avgPrice: r6(avg), costBasis: qty * avg, realizedPnL: realized, soldCost, totalBought: bought, events }
}

// Total result of a position: unrealized + realized + dividends, over the money put in.
export function positionResult(o: { quantity: number; avgPrice: number; currentPrice: number; realizedPnL: number; soldCost: number; dividends: number }) {
  const cost = o.quantity * o.avgPrice
  const value = o.quantity * o.currentPrice
  const unrealized = value - cost
  const total = unrealized + o.realizedPnL + o.dividends
  const base = cost + o.soldCost
  return {
    cost, value, unrealized,
    unrealizedPct: cost > 0 ? (unrealized / cost) * 100 : 0,
    total,
    totalPct: base > 0 ? (total / base) * 100 : 0,
  }
}

// ------------------------------------------------------------ compound growth

export interface ProjectionPoint {
  year: number
  invested: number // principal + contributions so far
  balance: number
  interest: number
  realBalance: number // today's purchasing power (if inflation was informed)
}

// Monthly compounding with an EFFECTIVE annual rate: i = (1 + a)^(1/12) - 1.
// Contributions are made at the end of each month. With a = 0 nothing is divided by zero.
export function compoundProjection(o: { principal: number; monthly: number; annualRatePct: number; years: number; inflationPct?: number }) {
  const years = Math.min(Math.max(Math.floor(o.years), 0), 100)
  const i = Math.pow(1 + o.annualRatePct / 100, 1 / 12) - 1
  const infl = (o.inflationPct || 0) / 100
  let balance = o.principal
  let invested = o.principal
  const series: ProjectionPoint[] = [{ year: 0, invested, balance, interest: 0, realBalance: balance }]

  for (let m = 1; m <= years * 12; m++) {
    balance = balance * (1 + i) + o.monthly
    invested += o.monthly
    if (m % 12 === 0) {
      const y = m / 12
      series.push({ year: y, invested, balance, interest: balance - invested, realBalance: balance / Math.pow(1 + infl, y) })
    }
  }
  const last = series[series.length - 1]
  return { series, finalBalance: last.balance, totalInvested: last.invested, interest: last.interest, realBalance: last.realBalance }
}

// ------------------------------------------------------------- passive income

export function passiveIncome(capital: number, annualYieldPct: number) {
  return { monthly: (capital * (annualYieldPct / 100)) / 12, annual: capital * (annualYieldPct / 100) }
}

export function requiredCapital(targetMonthly: number, annualYieldPct: number): number | null {
  if (!(annualYieldPct > 0) || !(targetMonthly >= 0)) return null
  return (targetMonthly * 12) / (annualYieldPct / 100)
}

// --------------------------------------------------------------- dividend goal

export interface DividendGoalInput {
  price: number // current price of the asset
  currentQty: number
  monthlyContribution: number
  targetMonthlyIncome: number
  // give ONE of the two:
  annualDividendPerShare?: number
  dividendYieldPct?: number
  reinvest?: boolean // reinvest received dividends in more shares
  maxYears?: number
}

export interface DividendGoalResult {
  annualDividendPerShare: number
  currentMonthlyIncome: number
  sharesNeeded: number
  capitalNeeded: number
  remainingShares: number
  remainingCapital: number
  monthsToGoal: number | null // null = not reached within the horizon with these inputs
  series: { year: number; shares: number; patrimony: number; monthlyIncome: number }[]
}

// Simulates month by month buying WHOLE shares with the cash available.
// Assumes constant price and constant dividend per share (no growth, no taxes,
// no brokerage fees): a conservative baseline, not a forecast.
export function dividendGoal(o: DividendGoalInput): DividendGoalResult | { error: string } {
  if (!(o.price > 0)) return { error: "Informe o preço do ativo" }
  const dps = o.annualDividendPerShare ?? (o.dividendYieldPct !== undefined ? o.price * (o.dividendYieldPct / 100) : NaN)
  if (!(dps > 0)) return { error: "Informe o dividendo anual por cota/ação ou o dividend yield" }
  if (!(o.targetMonthlyIncome > 0)) return { error: "Informe a renda mensal desejada" }
  if (o.currentQty < 0 || o.monthlyContribution < 0) return { error: "Valores não podem ser negativos" }

  const monthlyPerShare = dps / 12
  const sharesNeeded = Math.ceil(o.targetMonthlyIncome / monthlyPerShare - 1e-9)
  const remainingShares = Math.max(0, sharesNeeded - o.currentQty)
  const horizon = Math.min(Math.max(o.maxYears ?? 50, 1), 100) * 12

  let shares = o.currentQty
  let cash = 0
  let months: number | null = shares * monthlyPerShare >= o.targetMonthlyIncome - 1e-9 ? 0 : null
  const series: DividendGoalResult["series"] = [{ year: 0, shares, patrimony: shares * o.price, monthlyIncome: shares * monthlyPerShare }]

  const canGrow = o.monthlyContribution > 0 || (o.reinvest && shares > 0)
  if (months === null && canGrow) {
    for (let m = 1; m <= horizon; m++) {
      const income = shares * monthlyPerShare
      cash += o.monthlyContribution + (o.reinvest ? income : 0)
      const buy = Math.floor(cash / o.price + 1e-9)
      shares += buy
      cash -= buy * o.price
      if (m % 12 === 0) series.push({ year: m / 12, shares, patrimony: shares * o.price + cash, monthlyIncome: shares * monthlyPerShare })
      if (months === null && shares * monthlyPerShare >= o.targetMonthlyIncome - 1e-9) {
        months = m
        if (m % 12 !== 0) series.push({ year: m / 12, shares, patrimony: shares * o.price + cash, monthlyIncome: shares * monthlyPerShare })
        break
      }
    }
  }

  return {
    annualDividendPerShare: dps,
    currentMonthlyIncome: o.currentQty * monthlyPerShare,
    sharesNeeded,
    capitalNeeded: sharesNeeded * o.price,
    remainingShares,
    remainingCapital: remainingShares * o.price,
    monthsToGoal: months,
    series,
  }
}

// ------------------------------------------------------------------ chart data

// Net invested cost accumulated by month, built from the trade history.
export function contributionsByMonth(events: Replay["events"]) {
  const byMonth = new Map<string, number>()
  for (const e of events) {
    const k = e.date.toISOString().slice(0, 7)
    byMonth.set(k, (byMonth.get(k) || 0) + e.costDelta)
  }
  let cum = 0
  return [...byMonth.keys()].sort().map((k) => {
    cum += byMonth.get(k) as number
    return { month: k, net: byMonth.get(k) as number, cumulative: cum }
  })
}

// ------------------------------------------------------------------- portfolio

export interface PortfolioInput {
  investments: {
    id: string; name: string; type: string; ticker: string | null
    quantity: number; avgPrice: number; currentPrice: number
    createdAt: Date; userId: string; priceUpdatedAt: Date | null; priceSource: string | null
  }[]
  trades: { investmentId: string; type: "buy" | "sell"; quantity: number; price: number; date: Date }[]
  dividends: { investmentId: string; amount: number; date: Date }[]
  myId: string
  now?: Date
}

// Builds everything the Investments screen shows, from plain data.
// Quantity and average price come from the stored position; realized profit,
// cost of what was sold and the aportes chart come from replaying the history.
export function summarizePortfolio(inp: PortfolioInput) {
  const now = inp.now ?? new Date()
  const since12m = new Date(+now - 365 * 86_400_000)
  const events: Replay["events"] = []

  const items = inp.investments.map((i) => {
    const mine = inp.trades.filter((t) => t.investmentId === i.id)
    const rp = mine.length ? replayTrades(mine) : null
    const ok = rp && !rp.error ? rp : null
    if (ok) events.push(...ok.events)
    else if (!mine.length) events.push({ date: i.createdAt, costDelta: i.quantity * i.avgPrice }) // legacy asset: opening position

    const divs = inp.dividends.filter((d) => d.investmentId === i.id)
    const dividends = divs.reduce((a, d) => a + d.amount, 0)
    const dividends12m = divs.filter((d) => +d.date >= +since12m).reduce((a, d) => a + d.amount, 0)
    const realizedPnL = ok ? ok.realizedPnL : 0
    const soldCost = ok ? ok.soldCost : 0
    const res = positionResult({ quantity: i.quantity, avgPrice: i.avgPrice, currentPrice: i.currentPrice, realizedPnL, soldCost, dividends })

    return {
      id: i.id, name: i.name, type: i.type, ticker: i.ticker,
      quantity: i.quantity, avgPrice: i.avgPrice, currentPrice: i.currentPrice,
      priceUpdatedAt: i.priceUpdatedAt, priceSource: i.priceSource,
      isMine: i.userId === inp.myId,
      cost: res.cost, value: res.value, unrealized: res.unrealized, unrealizedPct: res.unrealizedPct,
      realizedPnL, soldCost, dividends, dividends12m, total: res.total, totalPct: res.totalPct,
    }
  })

  const sum = (pick: (i: (typeof items)[number]) => number) => items.reduce((a, i) => a + pick(i), 0)
  const cost = sum((i) => i.cost)
  const value = sum((i) => i.value)
  const realized = sum((i) => i.realizedPnL)
  const dividends = sum((i) => i.dividends)
  const dividends12m = sum((i) => i.dividends12m)
  // Base of the total return: money still invested + cost of what was already sold.
  const base = sum((i) => i.cost + i.soldCost)
  const total = value - cost + realized + dividends

  const byType = new Map<string, number>()
  for (const i of items) if (i.value > 0) byType.set(i.type, (byType.get(i.type) || 0) + i.value)

  return {
    items,
    totals: {
      cost, value,
      unrealized: value - cost,
      unrealizedPct: cost > 0 ? ((value - cost) / cost) * 100 : 0,
      realized, dividends, dividends12m,
      yieldOnCost12m: cost > 0 ? (dividends12m / cost) * 100 : 0,
      total, totalPct: base > 0 ? (total / base) * 100 : 0,
    },
    allocation: [...byType.entries()].map(([type, v]) => ({ type, value: v })),
    contributions: contributionsByMonth(events),
  }
}
