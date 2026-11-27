"use client"

import dynamic from "next/dynamic"
import { useMemo, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { usePrivacy } from "@/components/privacy-provider"
import { cn, formatCurrency } from "@/lib/utils"
import { compoundProjection, dividendGoal, passiveIncome, requiredCapital } from "@/lib/invest"

const MultiAreaChart = dynamic(() => import("@/components/dashboard-charts").then((m) => m.MultiAreaChart), {
  ssr: false,
  loading: () => <Skeleton className="h-[220px] w-full" />,
})

export interface ToolAsset {
  id: string
  name: string
  ticker: string | null
  quantity: number
  currentPrice: number
  priceUpdatedAt: string | null
  priceSource: string | null
}

// Reads numbers the Brazilian way: "1.234,56" = 1234.56, "1.500" = 1500 (thousands),
// "8.5" = 8.5 (decimal point also accepted).
const toNum = (s: string) => {
  const t = String(s).trim()
  if (t === "") return 0
  let n: number
  if (t.includes(",")) n = Number(t.replace(/\./g, "").replace(",", "."))
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) n = Number(t.replace(/\./g, ""))
  else n = Number(t)
  return Number.isFinite(n) ? n : NaN
}
const fmtWhen = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : null)
const label = "text-sm font-medium"
const field = "h-11"

function Result({ title, value, hint, strong }: { title: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className={cn("rounded-xl border p-3", strong && "border-primary/40 bg-primary/5")}>
      <p className="text-xs text-muted-foreground">{title}</p>
      <p className="truncate text-lg font-bold">{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function monthsText(m: number) {
  const y = Math.floor(m / 12)
  const r = m % 12
  return [y ? `${y} ${y === 1 ? "ano" : "anos"}` : "", r ? `${r} ${r === 1 ? "mês" : "meses"}` : ""].filter(Boolean).join(" e ") || "0 mês"
}

type Tab = "compound" | "income" | "goal"

export function InvestTools({ assets, portfolioValue }: { assets: ToolAsset[]; portfolioValue: number }) {
  const { hidden } = usePrivacy()
  const [tab, setTab] = useState<Tab>("compound")

  // --- compound interest
  const [c, setC] = useState({ principal: "10000", monthly: "500", rate: "10", years: "10", inflation: "" })
  const comp = useMemo(() => {
    const principal = toNum(c.principal), monthly = toNum(c.monthly), rate = toNum(c.rate), years = toNum(c.years)
    if (![principal, monthly, rate, years].every(Number.isFinite) || principal < 0 || monthly < 0 || rate < -50 || years < 1 || years > 100) return null
    const infl = c.inflation.trim() === "" ? 0 : toNum(c.inflation)
    if (!Number.isFinite(infl)) return null
    return { r: compoundProjection({ principal, monthly, annualRatePct: rate, years, inflationPct: infl }), infl }
  }, [c])

  // --- passive income
  const [pi, setPi] = useState({ mode: "capital" as "capital" | "target", value: "100000", yieldPct: "8" })
  const inc = useMemo(() => {
    const v = toNum(pi.value), y = toNum(pi.yieldPct)
    if (!Number.isFinite(v) || !Number.isFinite(y) || v < 0 || y <= 0) return null
    return pi.mode === "capital" ? { kind: "capital" as const, ...passiveIncome(v, y) } : { kind: "target" as const, capital: requiredCapital(v, y) as number }
  }, [pi])

  // --- dividend goal
  const [g, setG] = useState({ assetId: "", name: "", price: "", dpsMode: "yield" as "yield" | "dps", yieldPct: "8", dps: "", qty: "0", monthly: "1000", target: "1000", reinvest: false })
  const picked = assets.find((a) => a.id === g.assetId)
  const pickAsset = (id: string) => {
    const a = assets.find((x) => x.id === id)
    setG((p) => (a ? { ...p, assetId: id, name: a.ticker || a.name, price: String(a.currentPrice), qty: String(a.quantity) } : { ...p, assetId: "" }))
  }
  const goal = useMemo(() => {
    const price = toNum(g.price), qty = toNum(g.qty), monthly = toNum(g.monthly), target = toNum(g.target)
    const base = { price, currentQty: qty, monthlyContribution: monthly, targetMonthlyIncome: target, reinvest: g.reinvest }
    return g.dpsMode === "yield"
      ? dividendGoal({ ...base, dividendYieldPct: toNum(g.yieldPct) })
      : dividendGoal({ ...base, annualDividendPerShare: toNum(g.dps) })
  }, [g])

  const tabs: [Tab, string][] = [["compound", "Juros compostos"], ["income", "Renda passiva"], ["goal", "Meta de dividendos"]]

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Simuladores</CardTitle>
        <p className="text-xs text-muted-foreground">
          Projeções são <strong>estimativas</strong> feitas com os números que você informa. Não garantem rentabilidade, e
          rendimentos passados não garantem pagamentos futuros.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist">
          {tabs.map(([k, l]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn(
                "min-h-[44px] shrink-0 rounded-full border px-4 text-sm font-medium",
                tab === k ? "border-primary bg-primary text-white" : "bg-white dark:bg-gray-800"
              )}
            >
              {l}
            </button>
          ))}
        </div>

        {tab === "compound" && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {([["principal", "Valor inicial (R$)"], ["monthly", "Aporte mensal (R$)"], ["rate", "Taxa ao ano (%)"], ["years", "Prazo (anos)"], ["inflation", "Inflação ao ano (%, opcional)"]] as const).map(([k, l]) => (
                <div key={k} className="space-y-1.5">
                  <label className={label} htmlFor={`c-${k}`}>{l}</label>
                  <Input id={`c-${k}`} inputMode="decimal" value={c[k]} onChange={(e) => setC({ ...c, [k]: e.target.value })} className={field} />
                </div>
              ))}
            </div>
            {!comp ? (
              <p className="text-sm text-red-600">Confira os valores: prazo de 1 a 100 anos e números válidos.</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Result strong title="Valor final estimado" value={formatCurrency(comp.r.finalBalance)} />
                  <Result title="Total investido" value={formatCurrency(comp.r.totalInvested)} />
                  <Result title="Juros estimados" value={formatCurrency(comp.r.interest)} />
                  {comp.infl > 0 && <Result title="Valor de hoje (sem inflação)" value={formatCurrency(comp.r.realBalance)} hint={`inflação de ${comp.infl}% ao ano`} />}
                </div>
                <MultiAreaChart
                  hidden={hidden}
                  data={comp.r.series.map((p) => ({ label: `${p.year}a`, invested: p.invested, balance: p.balance }))}
                  series={[{ key: "invested", label: "Investido", color: "#6b7280" }, { key: "balance", label: "Valor estimado", color: "#2563eb" }]}
                />
                <p className="text-xs text-muted-foreground">Taxa efetiva ao ano, capitalização mensal, aportes feitos no fim de cada mês. Sem impostos nem taxas.</p>
              </>
            )}
          </div>
        )}

        {tab === "income" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {([["capital", "Tenho capital"], ["target", "Quero uma renda"]] as const).map(([k, l]) => (
                <button key={k} onClick={() => setPi({ ...pi, mode: k })} aria-pressed={pi.mode === k}
                  className={cn("min-h-[44px] rounded-lg border text-sm", pi.mode === k ? "border-primary bg-primary/10 font-medium text-primary" : "text-gray-600")}>
                  {l}
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className={label} htmlFor="pi-v">{pi.mode === "capital" ? "Capital investido (R$)" : "Renda mensal desejada (R$)"}</label>
                <Input id="pi-v" inputMode="decimal" value={pi.value} onChange={(e) => setPi({ ...pi, value: e.target.value })} className={field} />
                {pi.mode === "capital" && portfolioValue > 0 && (
                  <button onClick={() => setPi({ ...pi, value: String(Math.round(portfolioValue * 100) / 100) })} className="min-h-[44px] text-sm font-medium text-primary">
                    Usar meu patrimônio investido ({formatCurrency(portfolioValue)})
                  </button>
                )}
              </div>
              <div className="space-y-1.5">
                <label className={label} htmlFor="pi-y">Rendimento médio ao ano (%)</label>
                <Input id="pi-y" inputMode="decimal" value={pi.yieldPct} onChange={(e) => setPi({ ...pi, yieldPct: e.target.value })} className={field} />
              </div>
            </div>
            {!inc ? (
              <p className="text-sm text-red-600">Informe valores válidos (rendimento maior que zero).</p>
            ) : inc.kind === "capital" ? (
              <div className="grid grid-cols-2 gap-3">
                <Result strong title="Renda mensal estimada" value={formatCurrency(inc.monthly)} />
                <Result title="Renda anual estimada" value={formatCurrency(inc.annual)} />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Result strong title="Capital necessário" value={formatCurrency(inc.capital)} />
                <Result
                  title="Falta investir"
                  value={formatCurrency(Math.max(0, inc.capital - portfolioValue))}
                  hint={portfolioValue > 0 ? `considerando ${formatCurrency(portfolioValue)} já investidos` : undefined}
                />
              </div>
            )}
          </div>
        )}

        {tab === "goal" && (
          <div className="space-y-4">
            {assets.length > 0 && (
              <div className="space-y-1.5">
                <label className={label} htmlFor="g-asset">Ativo desejado</label>
                <Select id="g-asset" value={g.assetId} onChange={(e) => pickAsset(e.target.value)} className={field}>
                  <option value="">Outro ativo (informar manualmente)</option>
                  {assets.map((a) => <option key={a.id} value={a.id}>{a.ticker || a.name}</option>)}
                </Select>
                {picked && (
                  <p className="text-xs text-muted-foreground">
                    Preço do seu cadastro: {picked.priceSource ? `fonte ${picked.priceSource}` : "informado por você"}
                    {picked.priceUpdatedAt ? `, atualizado em ${fmtWhen(picked.priceUpdatedAt)}` : ""}.
                  </p>
                )}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <label className={label} htmlFor="g-price">Preço da cota/ação (R$)</label>
                <Input id="g-price" inputMode="decimal" value={g.price} onChange={(e) => setG({ ...g, price: e.target.value })} className={field} />
              </div>
              <div className="space-y-1.5">
                <label className={label} htmlFor="g-div">
                  {g.dpsMode === "yield" ? "Dividend yield ao ano (%)" : "Dividendo por cota ao ano (R$)"}
                </label>
                <Input
                  id="g-div" inputMode="decimal"
                  value={g.dpsMode === "yield" ? g.yieldPct : g.dps}
                  onChange={(e) => setG(g.dpsMode === "yield" ? { ...g, yieldPct: e.target.value } : { ...g, dps: e.target.value })}
                  className={field}
                />
                <button onClick={() => setG({ ...g, dpsMode: g.dpsMode === "yield" ? "dps" : "yield" })} className="min-h-[44px] text-sm font-medium text-primary">
                  {g.dpsMode === "yield" ? "Prefiro informar em R$ por cota" : "Prefiro informar o yield em %"}
                </button>
              </div>
              <div className="space-y-1.5">
                <label className={label} htmlFor="g-qty">Quantidade atual</label>
                <Input id="g-qty" inputMode="decimal" value={g.qty} onChange={(e) => setG({ ...g, qty: e.target.value })} className={field} />
              </div>
              <div className="space-y-1.5">
                <label className={label} htmlFor="g-m">Aporte mensal (R$)</label>
                <Input id="g-m" inputMode="decimal" value={g.monthly} onChange={(e) => setG({ ...g, monthly: e.target.value })} className={field} />
              </div>
              <div className="space-y-1.5">
                <label className={label} htmlFor="g-t">Renda mensal desejada (R$)</label>
                <Input id="g-t" inputMode="decimal" value={g.target} onChange={(e) => setG({ ...g, target: e.target.value })} className={field} />
              </div>
              <label className="flex min-h-[44px] items-center gap-2 self-end text-sm">
                <input type="checkbox" checked={g.reinvest} onChange={(e) => setG({ ...g, reinvest: e.target.checked })} className="h-5 w-5" />
                Reinvestir os dividendos recebidos
              </label>
            </div>

            {"error" in goal ? (
              <p className="text-sm text-red-600">{goal.error}</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                  <Result strong title="Cotas necessárias" value={goal.sharesNeeded.toLocaleString("pt-BR")} hint={`renda atual: ${formatCurrency(goal.currentMonthlyIncome)}/mês`} />
                  <Result title="Capital necessário" value={formatCurrency(goal.capitalNeeded)} />
                  <Result title="Falta investir" value={formatCurrency(goal.remainingCapital)} hint={`${goal.remainingShares.toLocaleString("pt-BR")} cotas`} />
                  <Result
                    strong
                    title="Tempo estimado"
                    value={goal.monthsToGoal === null ? "Não alcança" : goal.monthsToGoal === 0 ? "Já alcançada" : monthsText(goal.monthsToGoal)}
                    hint={goal.monthsToGoal === null ? "no horizonte de 50 anos com esses valores" : undefined}
                  />
                  <Result title="Renda ao final" value={formatCurrency(goal.series[goal.series.length - 1].monthlyIncome)} hint="por mês, na data estimada" />
                  <Result title="Patrimônio ao final" value={formatCurrency(goal.series[goal.series.length - 1].patrimony)} />
                </div>
                {goal.series.length > 1 && (
                  <>
                    <MultiAreaChart
                      hidden={hidden}
                      data={goal.series.map((p) => ({ label: `${p.year % 1 === 0 ? p.year : p.year.toFixed(1)}a`, patrimony: p.patrimony }))}
                      series={[{ key: "patrimony", label: "Patrimônio no ativo", color: "#16a34a" }]}
                    />
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[420px] text-sm">
                        <thead>
                          <tr className="border-b text-left text-xs text-muted-foreground">
                            <th className="py-2 font-medium">Ano</th><th className="font-medium">Cotas</th><th className="font-medium">Patrimônio</th><th className="font-medium">Renda/mês</th>
                          </tr>
                        </thead>
                        <tbody>
                          {goal.series.slice(1, 11).map((p) => (
                            <tr key={p.year} className="border-b last:border-0">
                              <td className="py-2">{p.year % 1 === 0 ? p.year : p.year.toFixed(1)}</td>
                              <td>{p.shares.toLocaleString("pt-BR")}</td>
                              <td>{formatCurrency(p.patrimony)}</td>
                              <td>{formatCurrency(p.monthlyIncome)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                <p className="text-xs text-muted-foreground">
                  Premissas: preço da cota e dividendo por cota constantes, compra de cotas inteiras, sem impostos, corretagem
                  ou variação de preço. Dividendos reais variam e podem ser menores.
                </p>
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
