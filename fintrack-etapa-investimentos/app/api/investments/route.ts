import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { z } from "zod"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { getScope } from "@/lib/scope"
import { brToday, parseDateOnly } from "@/lib/finance"
import { summarizePortfolio } from "@/lib/invest"
import { normalizeTicker } from "@/lib/quotes"

const createSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome do ativo").max(120),
  type: z.enum(["stock", "fii", "crypto", "etf", "fixed_income"]),
  ticker: z.string().max(20).optional().nullable(),
  quantity: z.number().positive("Informe uma quantidade maior que zero").max(1e12),
  avgPrice: z.number().min(0).max(1e9),
  currentPrice: z.number().min(0).max(1e9).optional(),
  date: z.string().optional(),
})

const num = (v: any) => Number(v || 0)

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  }
  const userId = session.user.id
  const { ids } = await getScope(userId)

  const [investments, trades, dividends] = await Promise.all([
    prisma.investment.findMany({ where: { userId: { in: ids } }, orderBy: { createdAt: "desc" } }),
    prisma.assetTransaction.findMany({ where: { investment: { userId: { in: ids } } }, select: { investmentId: true, type: true, quantity: true, price: true, date: true } }),
    prisma.dividend.findMany({ where: { userId: { in: ids } }, select: { investmentId: true, amount: true, date: true } }),
  ])

  const s = summarizePortfolio({
    investments: investments.map((i: any) => ({
      id: i.id, name: i.name, type: i.type, ticker: i.ticker,
      quantity: num(i.quantity), avgPrice: num(i.avgPrice), currentPrice: num(i.currentPrice),
      createdAt: i.createdAt, userId: i.userId, priceUpdatedAt: i.priceUpdatedAt, priceSource: i.priceSource,
    })),
    trades: trades.map((t: any) => ({ investmentId: t.investmentId, type: t.type, quantity: num(t.quantity), price: num(t.price), date: t.date })),
    dividends: dividends.map((d: any) => ({ investmentId: d.investmentId, amount: num(d.amount), date: d.date })),
    myId: userId,
    now: brToday(),
  })

  return NextResponse.json({
    investments: s.items,
    totals: s.totals,
    allocation: s.allocation,
    contributions: s.contributions,
  })
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Dados inválidos" }, { status: 400 })
  }
  const { name, type, ticker, quantity, avgPrice, currentPrice, date } = parsed.data

  let when = brToday()
  if (date) {
    const p = parseDateOnly(date)
    if (!p || +p > +brToday()) return NextResponse.json({ error: "Data inválida" }, { status: 400 })
    when = p
  }
  const cleanTicker = ticker ? normalizeTicker(ticker) : null
  if (ticker && !cleanTicker) {
    return NextResponse.json({ error: "Ticker inválido (use só letras e números, ex.: PETR4)" }, { status: 400 })
  }

  const investment = await prisma.investment.create({
    data: {
      name, type, ticker: cleanTicker, quantity, avgPrice,
      currentPrice: currentPrice ?? avgPrice,
      priceSource: "manual",
      priceUpdatedAt: new Date(),
      userId: session.user.id,
      assetTransactions: { create: { type: "buy", quantity, price: avgPrice, date: when } },
    },
  })
  return NextResponse.json({ success: true, investment: { id: investment.id } }, { status: 201 })
}
