import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { fetchBrapiQuote, normalizeTicker, QUOTABLE_TYPES, QUOTE_SOURCE, type QuoteFailure } from "@/lib/quotes"

export const maxDuration = 30

const MAX_TICKERS = 15 // free brapi plan: one asset per request
const FRESH_MS = 5 * 60_000 // do not spend quota re-fetching what was just updated

// Updates the current price of the user's own listed assets from brapi.dev,
// saving the quote's timestamp and the source next to each price.
export async function POST() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const token = process.env.BRAPI_TOKEN || undefined
  const mine = await prisma.investment.findMany({
    where: { userId: session.user.id, ticker: { not: null }, type: { in: [...QUOTABLE_TYPES] } },
    select: { id: true, ticker: true, priceSource: true, priceUpdatedAt: true },
  })

  const list = mine
    .map((i: any) => ({ ...i, t: normalizeTicker(i.ticker) }))
    .filter((i: any) => i.t)
    .slice(0, MAX_TICKERS)

  const updated: { ticker: string; price: number; at: Date }[] = []
  const failed: { ticker: string; reason: QuoteFailure }[] = []
  let skipped = 0

  const todo = list.filter((i: any) => {
    const fresh = i.priceSource === QUOTE_SOURCE && i.priceUpdatedAt && Date.now() - +i.priceUpdatedAt < FRESH_MS
    if (fresh) skipped++
    return !fresh
  })

  for (let k = 0; k < todo.length; k += 5) {
    const chunk = todo.slice(k, k + 5)
    const results = await Promise.all(chunk.map((i: any) => fetchBrapiQuote(i.t, token)))
    for (let j = 0; j < chunk.length; j++) {
      const r = results[j]
      if ("failure" in r) {
        failed.push({ ticker: chunk[j].t, reason: r.failure })
        continue
      }
      await prisma.investment.update({
        where: { id: chunk[j].id },
        data: { currentPrice: r.quote.price, priceUpdatedAt: r.quote.at, priceSource: QUOTE_SOURCE },
      })
      updated.push({ ticker: r.quote.ticker, price: r.quote.price, at: r.quote.at })
    }
  }

  return NextResponse.json({ updated, failed, skipped, tokenConfigured: !!token, source: QUOTE_SOURCE, total: list.length })
}
