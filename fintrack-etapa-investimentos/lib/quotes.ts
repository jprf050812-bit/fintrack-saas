// Market quotes from brapi.dev (B3 data). Optional: without BRAPI_TOKEN only a few
// test tickers answer; for the rest the user keeps typing the price manually.
// Every price saved from here records its SOURCE and the quote's own timestamp.

export const QUOTE_SOURCE = "brapi.dev (B3)"
export const QUOTABLE_TYPES = ["stock", "fii", "etf"] as const

export function normalizeTicker(raw: string | null | undefined): string | null {
  const t = (raw || "").trim().toUpperCase()
  return /^[A-Z0-9]{4,12}$/.test(t) ? t : null
}

export interface Quote {
  ticker: string
  price: number
  at: Date // when the exchange data was produced (not when we asked)
}

// Pure: validates the provider's JSON before anything is saved.
export function parseBrapiQuote(json: any, ticker: string, now = new Date()): Quote | null {
  const r = json?.results?.[0]
  const price = Number(r?.regularMarketPrice)
  if (!r || !Number.isFinite(price) || price <= 0 || price > 1e9) return null
  if (r.currency && r.currency !== "BRL") return null
  if (r.symbol && String(r.symbol).toUpperCase() !== ticker) return null

  let at = new Date(r.regularMarketTime)
  if (Number.isNaN(+at) || +at > +now + 60_000) at = now // missing/invalid/future timestamp
  return { ticker, price: Math.round(price * 1e6) / 1e6, at }
}

export type QuoteFailure = "token" | "not_found" | "limit" | "unavailable"

export async function fetchBrapiQuote(ticker: string, token?: string): Promise<{ quote: Quote } | { failure: QuoteFailure }> {
  try {
    const res = await fetch(`https://brapi.dev/api/quote/${encodeURIComponent(ticker)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    })
    if (res.status === 401 || res.status === 403) return { failure: "token" }
    if (res.status === 404) return { failure: "not_found" }
    if (res.status === 402 || res.status === 429) return { failure: "limit" }
    if (!res.ok) return { failure: "unavailable" }
    const quote = parseBrapiQuote(await res.json(), ticker)
    return quote ? { quote } : { failure: "not_found" }
  } catch {
    return { failure: "unavailable" }
  }
}
