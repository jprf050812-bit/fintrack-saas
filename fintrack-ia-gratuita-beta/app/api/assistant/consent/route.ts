import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { AI_CONSENT_COOKIE, externalProvider } from "@/lib/assistant/consent"

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  }
  const body = await req.json().catch(() => null)
  const enabled = body?.enabled === true

  if (enabled && !externalProvider()) {
    return NextResponse.json({ error: "Nenhuma IA está configurada neste servidor" }, { status: 400 })
  }

  const res = NextResponse.json({ success: true, enabled })
  res.cookies.set(AI_CONSENT_COOKIE, enabled ? "1" : "0", {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  })
  return res
}
