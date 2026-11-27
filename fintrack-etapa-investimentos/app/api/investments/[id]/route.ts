import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { z } from "zod"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { getScope } from "@/lib/scope"
import { normalizeTicker } from "@/lib/quotes"

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  ticker: z.string().max(20).optional().nullable(),
  currentPrice: z.number().min(0).max(1e9).optional(),
})

const num = (v: any) => Number(v || 0)

// History of one asset: purchases/sales and dividends.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const { ids } = await getScope(session.user.id)

  const inv = await prisma.investment.findFirst({ where: { id: params.id, userId: { in: ids } } })
  if (!inv) return NextResponse.json({ error: "Ativo não encontrado" }, { status: 404 })

  const [trades, dividends] = await Promise.all([
    prisma.assetTransaction.findMany({ where: { investmentId: inv.id }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }),
    prisma.dividend.findMany({ where: { investmentId: inv.id }, orderBy: { date: "desc" } }),
  ])
  return NextResponse.json({
    isMine: inv.userId === session.user.id,
    trades: trades.map((t: any) => ({ id: t.id, type: t.type, quantity: num(t.quantity), price: num(t.price), date: t.date })),
    dividends: dividends.map((d: any) => ({ id: d.id, amount: num(d.amount), kind: d.kind, date: d.date, notes: d.notes })),
  })
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 })
  const d = parsed.data

  let ticker: string | null | undefined = undefined
  if (d.ticker !== undefined) {
    ticker = d.ticker ? normalizeTicker(d.ticker) : null
    if (d.ticker && !ticker) return NextResponse.json({ error: "Ticker inválido (use só letras e números, ex.: PETR4)" }, { status: 400 })
  }

  const res = await prisma.investment.updateMany({
    where: { id: params.id, userId: session.user.id },
    data: {
      name: d.name,
      ticker,
      // a price typed by the user is recorded as manual, with the time of the edit
      ...(d.currentPrice !== undefined ? { currentPrice: d.currentPrice, priceSource: "manual", priceUpdatedAt: new Date() } : {}),
    },
  })
  if (res.count === 0) return NextResponse.json({ error: "Ativo não encontrado" }, { status: 404 })
  return NextResponse.json({ success: true })
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const res = await prisma.investment.deleteMany({ where: { id: params.id, userId: session.user.id } })
  if (res.count === 0) return NextResponse.json({ error: "Ativo não encontrado" }, { status: 404 })
  return NextResponse.json({ success: true })
}
