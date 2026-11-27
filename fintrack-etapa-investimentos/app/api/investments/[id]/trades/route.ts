import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { z } from "zod"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { brToday, parseDateOnly } from "@/lib/finance"
import { replayTrades } from "@/lib/invest"

const schema = z.object({
  type: z.enum(["buy", "sell"]),
  quantity: z.number().positive("Informe uma quantidade maior que zero").max(1e12),
  price: z.number().min(0, "Preço inválido").max(1e9),
  date: z.string().optional(),
})

const num = (v: any) => Number(v || 0)

// Registers a purchase (aporte) or sale and recomputes quantity and average price
// from the whole history, so the position can never drift out of sync.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Dados inválidos" }, { status: 400 })
  const d = parsed.data

  let when = brToday()
  if (d.date) {
    const p = parseDateOnly(d.date)
    if (!p || +p > +brToday()) return NextResponse.json({ error: "Data inválida (não pode ser futura)" }, { status: 400 })
    when = p
  }

  const inv = await prisma.investment.findFirst({ where: { id: params.id, userId: session.user.id } })
  if (!inv) return NextResponse.json({ error: "Ativo não encontrado" }, { status: 404 })

  const existing = await prisma.assetTransaction.findMany({ where: { investmentId: inv.id } })
  const history = existing.map((t: any) => ({ type: t.type as "buy" | "sell", quantity: num(t.quantity), price: num(t.price), date: t.date as Date }))
  // Legacy asset with no history: its current position becomes the opening purchase.
  const needsOpening = history.length === 0 && num(inv.quantity) > 0
  if (needsOpening) history.push({ type: "buy", quantity: num(inv.quantity), price: num(inv.avgPrice), date: inv.createdAt })

  const next = replayTrades([...history, { type: d.type, quantity: d.quantity, price: d.price, date: when }])
  if (next.error) {
    return NextResponse.json({ error: "Você não pode vender mais do que possui nessa data" }, { status: 400 })
  }

  await prisma.$transaction(async (db) => {
    if (needsOpening) {
      await db.assetTransaction.create({
        data: { investmentId: inv.id, type: "buy", quantity: num(inv.quantity), price: num(inv.avgPrice), date: inv.createdAt },
      })
    }
    await db.assetTransaction.create({
      data: { investmentId: inv.id, type: d.type, quantity: d.quantity, price: d.price, date: when },
    })
    await db.investment.update({ where: { id: inv.id }, data: { quantity: next.quantity, avgPrice: next.avgPrice } })
  })

  return NextResponse.json({ success: true, quantity: next.quantity, avgPrice: next.avgPrice }, { status: 201 })
}
