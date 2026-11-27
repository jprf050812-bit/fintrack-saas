import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { z } from "zod"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { brToday, parseDateOnly } from "@/lib/finance"

const schema = z.object({
  amount: z.number().positive("Informe um valor maior que zero").max(1e9),
  kind: z.enum(["dividend", "jcp", "income"]).default("dividend"),
  date: z.string().optional(),
  notes: z.string().trim().max(200).optional().nullable(),
})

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

  const inv = await prisma.investment.findFirst({ where: { id: params.id, userId: session.user.id }, select: { id: true } })
  if (!inv) return NextResponse.json({ error: "Ativo não encontrado" }, { status: 404 })

  await prisma.dividend.create({
    data: { investmentId: inv.id, userId: session.user.id, amount: d.amount, kind: d.kind, date: when, notes: d.notes || null },
  })
  return NextResponse.json({ success: true }, { status: 201 })
}
