import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

export async function DELETE(_req: Request, { params }: { params: { id: string; dividendId: string } }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  const res = await prisma.dividend.deleteMany({
    where: { id: params.dividendId, investmentId: params.id, userId: session.user.id },
  })
  if (res.count === 0) return NextResponse.json({ error: "Provento não encontrado" }, { status: 404 })
  return NextResponse.json({ success: true })
}
