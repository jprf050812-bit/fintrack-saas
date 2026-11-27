import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { replayTrades } from "@/lib/invest"

const num = (v: any) => Number(v || 0)

// Deleting a trade is allowed only if the rest of the history stays valid
// (e.g. you cannot delete a purchase that a later sale depends on).
export async function DELETE(_req: Request, { params }: { params: { id: string; tradeId: string } }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const inv = await prisma.investment.findFirst({ where: { id: params.id, userId: session.user.id } })
  if (!inv) return NextResponse.json({ error: "Ativo não encontrado" }, { status: 404 })

  const all = await prisma.assetTransaction.findMany({ where: { investmentId: inv.id } })
  if (!all.some((t: any) => t.id === params.tradeId)) return NextResponse.json({ error: "Operação não encontrada" }, { status: 404 })

  const rest = all.filter((t: any) => t.id !== params.tradeId).map((t: any) => ({ type: t.type as "buy" | "sell", quantity: num(t.quantity), price: num(t.price), date: t.date as Date }))
  const next = replayTrades(rest)
  if (next.error) {
    return NextResponse.json({ error: "Não é possível excluir: uma venda posterior depende desta compra" }, { status: 400 })
  }

  await prisma.$transaction([
    prisma.assetTransaction.delete({ where: { id: params.tradeId } }),
    prisma.investment.update({ where: { id: inv.id }, data: { quantity: next.quantity, avgPrice: next.avgPrice } }),
  ])
  return NextResponse.json({ success: true })
}
