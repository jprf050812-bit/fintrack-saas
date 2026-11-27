"use client"

import dynamic from "next/dynamic"
import { useCallback, useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { Modal } from "@/components/ui/modal"
import { Skeleton } from "@/components/ui/skeleton"
import { InvestTools } from "@/components/invest-tools"
import { usePrivacy } from "@/components/privacy-provider"
import { cn, formatCurrency, formatDate } from "@/lib/utils"
import {
  Plus, RefreshCw, TrendingUp, TrendingDown, Wallet, Coins, Loader2, History, Trash2, ShoppingCart, BadgeDollarSign, Pencil,
} from "lucide-react"

const chartLoading = () => <Skeleton className="h-[200px] w-full" />
const CategoryDonut = dynamic(() => import("@/components/dashboard-charts").then((m) => m.CategoryDonut), { ssr: false, loading: chartLoading })
const EvolutionChart = dynamic(() => import("@/components/dashboard-charts").then((m) => m.EvolutionChart), { ssr: false, loading: chartLoading })

interface Asset {
  id: string
  name: string
  type: string
  ticker: string | null
  quantity: number
  avgPrice: number
  currentPrice: number
  priceUpdatedAt: string | null
  priceSource: string | null
  isMine: boolean
  cost: number
  value: number
  unrealized: number
  unrealizedPct: number
  realizedPnL: number
  dividends: number
  dividends12m: number
  total: number
  totalPct: number
}
interface Totals {
  cost: number; value: number; unrealized: number; unrealizedPct: number; realized: number
  dividends: number; dividends12m: number; yieldOnCost12m: number; total: number; totalPct: number
}
interface Trade { id: string; type: string; quantity: number; price: number; date: string }
interface Div { id: string; amount: number; kind: string; date: string; notes: string | null }

const TYPE_LABEL: Record<string, string> = { stock: "Ação", fii: "FII", crypto: "Cripto", etf: "ETF", fixed_income: "Renda Fixa" }
const TYPE_COLOR: Record<string, string> = { stock: "#2563eb", fii: "#16a34a", crypto: "#f59e0b", etf: "#8b5cf6", fixed_income: "#0891b2" }
const KIND_LABEL: Record<string, string> = { dividend: "Dividendo", jcp: "JCP", income: "Rendimento" }
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]

const pad = (n: number) => String(n).padStart(2, "0")
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const fmtWhen = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
// prices below R$ 1 (crypto) need more than 2 decimals to be readable
const fmtPrice = (v: number) =>
  v >= 1 || v === 0 ? formatCurrency(v) : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 6 })
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2).replace(".", ",")}%`
const tone = (v: number) => (v > 0 ? "text-green-600" : v < 0 ? "text-red-600" : "text-gray-500")
const daysAgo = (iso: string | null) => (iso ? Math.floor((Date.now() - +new Date(iso)) / 86_400_000) : null)

const label = "text-sm font-medium"
const field = "h-11"
const emptyNew = { name: "", type: "stock", ticker: "", quantity: "", avgPrice: "", currentPrice: "", date: todayIso() }

export default function InvestmentsPage() {
  const { hidden } = usePrivacy()
  const [assets, setAssets] = useState<Asset[]>([])
  const [totals, setTotals] = useState<Totals | null>(null)
  const [allocation, setAllocation] = useState<{ type: string; value: number }[]>([])
  const [contrib, setContrib] = useState<{ month: string; cumulative: number }[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [refreshing, setRefreshing] = useState(false)

  const [modal, setModal] = useState<null | "new" | "trade" | "dividend" | "price" | "history">(null)
  const [target, setTarget] = useState<Asset | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState("")
  const [form, setForm] = useState(emptyNew)
  const [trade, setTrade] = useState({ type: "buy", quantity: "", price: "", date: todayIso() })
  const [div, setDiv] = useState({ amount: "", kind: "dividend", date: todayIso(), notes: "" })
  const [price, setPrice] = useState("")
  const [history, setHistory] = useState<{ trades: Trade[]; dividends: Div[] } | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/investments")
      if (!res.ok) throw new Error()
      const d = await res.json()
      setAssets(d.investments)
      setTotals(d.totals)
      setAllocation(d.allocation)
      setContrib(d.contributions)
      setError("")
    } catch {
      setError("Não foi possível carregar seus investimentos.")
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(""), 6000)
    return () => clearTimeout(t)
  }, [notice])

  const call = async (url: string, method: string, body?: unknown) => {
    setBusy(true)
    setFormError("")
    try {
      const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setFormError(data.error || "Erro ao salvar"); return null }
      return data
    } catch {
      setFormError("Sem conexão. Nada foi salvo.")
      return null
    } finally {
      setBusy(false)
    }
  }

  const open = (m: typeof modal, a: Asset | null = null) => {
    setTarget(a)
    setFormError("")
    if (m === "new") setForm({ ...emptyNew, date: todayIso() })
    if (m === "trade" && a) setTrade({ type: "buy", quantity: "", price: String(a.currentPrice || ""), date: todayIso() })
    if (m === "dividend") setDiv({ amount: "", kind: a?.type === "fii" ? "income" : "dividend", date: todayIso(), notes: "" })
    if (m === "price" && a) setPrice(String(a.currentPrice))
    setModal(m)
  }

  const loadHistory = async (a: Asset) => {
    open("history", a)
    setHistory(null)
    const res = await fetch(`/api/investments/${a.id}`)
    if (res.ok) setHistory(await res.json())
    else setFormError("Não foi possível carregar o histórico.")
  }

  const submitNew = async (e: React.FormEvent) => {
    e.preventDefault()
    const quantity = Number(form.quantity.replace(",", "."))
    const avgPrice = Number(form.avgPrice.replace(",", "."))
    if (!form.name.trim()) return setFormError("Informe o nome do ativo")
    if (!(quantity > 0)) return setFormError("Informe uma quantidade maior que zero")
    if (!(avgPrice >= 0) || form.avgPrice === "") return setFormError("Informe o preço médio")
    const cp = form.currentPrice ? Number(form.currentPrice.replace(",", ".")) : undefined
    const ok = await call("/api/investments", "POST", {
      name: form.name, type: form.type, ticker: form.ticker || null, quantity, avgPrice, currentPrice: cp, date: form.date || undefined,
    })
    if (ok) { setModal(null); setNotice("Ativo cadastrado."); load() }
  }

  const submitTrade = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!target) return
    const quantity = Number(trade.quantity.replace(",", "."))
    const p = Number(trade.price.replace(",", "."))
    if (!(quantity > 0)) return setFormError("Informe uma quantidade maior que zero")
    if (!(p >= 0) || trade.price === "") return setFormError("Informe o preço por unidade")
    const ok = await call(`/api/investments/${target.id}/trades`, "POST", { type: trade.type, quantity, price: p, date: trade.date })
    if (ok) { setModal(null); setNotice(trade.type === "buy" ? "Compra registrada." : "Venda registrada."); load() }
  }

  const submitDividend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!target) return
    const amount = Number(div.amount.replace(",", "."))
    if (!(amount > 0)) return setFormError("Informe um valor maior que zero")
    const ok = await call(`/api/investments/${target.id}/dividends`, "POST", { amount, kind: div.kind, date: div.date, notes: div.notes || null })
    if (ok) { setModal(null); setNotice("Provento registrado."); load() }
  }

  const submitPrice = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!target) return
    const p = Number(price.replace(",", "."))
    if (!(p >= 0) || price === "") return setFormError("Informe um preço válido")
    const ok = await call(`/api/investments/${target.id}`, "PATCH", { currentPrice: p })
    if (ok) { setModal(null); setNotice("Preço atualizado (registrado como manual)."); load() }
  }

  const removeAsset = async (a: Asset) => {
    if (!confirm(`Excluir "${a.ticker || a.name}"? Todo o histórico de compras, vendas e proventos dele será apagado.`)) return
    const ok = await call(`/api/investments/${a.id}`, "DELETE")
    if (ok) { setNotice("Ativo excluído."); load() } else setNotice(formError || "Não foi possível excluir.")
  }

  const removeTrade = async (id: string) => {
    if (!target || !confirm("Excluir esta operação? A quantidade e o preço médio serão recalculados.")) return
    const ok = await call(`/api/investments/${target.id}/trades/${id}`, "DELETE")
    if (ok) { await loadHistory(target); load() }
  }

  const removeDividend = async (id: string) => {
    if (!target || !confirm("Excluir este provento?")) return
    const ok = await call(`/api/investments/${target.id}/dividends/${id}`, "DELETE")
    if (ok) { await loadHistory(target); load() }
  }

  const refreshQuotes = async () => {
    setRefreshing(true)
    try {
      const res = await fetch("/api/investments/refresh", { method: "POST" })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setNotice(d.error || "Não foi possível atualizar as cotações."); return }
      const parts: string[] = []
      if (d.total === 0) parts.push("Nenhum ativo listado (ação, FII ou ETF com ticker) para atualizar.")
      if (d.updated.length) parts.push(`${d.updated.length} cotação(ões) atualizada(s). Fonte: ${d.source}.`)
      if (d.skipped) parts.push(`${d.skipped} já estava(m) atualizada(s) há menos de 5 minutos.`)
      const tokenFails = d.failed.filter((f: any) => f.reason === "token").map((f: any) => f.ticker)
      if (tokenFails.length) parts.push(`${tokenFails.join(", ")}: sem o token da brapi só alguns ativos de teste respondem. Configure BRAPI_TOKEN (gratuito em brapi.dev); até lá, o preço desses segue manual.`)
      const other = d.failed.filter((f: any) => f.reason !== "token")
      if (other.length) parts.push(`Não consegui atualizar: ${other.map((f: any) => `${f.ticker} (${f.reason === "not_found" ? "não encontrado" : f.reason === "limit" ? "limite da API" : "serviço indisponível"})`).join(", ")}.`)
      setNotice(parts.join(" "))
      load()
    } catch {
      setNotice("Sem conexão. Os preços não foram alterados.")
    } finally {
      setRefreshing(false)
    }
  }

  const donut = allocation.map((a) => ({ name: TYPE_LABEL[a.type] || a.type, color: TYPE_COLOR[a.type] || "#6b7280", value: a.value }))
  const donutTotal = donut.reduce((a, d) => a + d.value, 0)
  const contribData = contrib.map((c) => ({ label: `${MONTHS[Number(c.month.slice(5, 7)) - 1]}/${c.month.slice(2, 4)}`, cumulative: c.cumulative }))
  const quotable = assets.some((a) => a.isMine && a.ticker && ["stock", "fii", "etf"].includes(a.type))
  const held = assets.filter((a) => a.quantity > 0)

  return (
    <div className="space-y-5 pb-24 md:pb-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Investimentos</h1>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={refreshQuotes} disabled={refreshing || !quotable} className="h-11">
            {refreshing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />} Atualizar cotações
          </Button>
          <Button onClick={() => open("new")} className="h-11"><Plus className="mr-2 h-4 w-4" /> Novo ativo</Button>
        </div>
      </div>

      {notice && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</div>}
      {error && (
        <Card className="border-red-200"><CardContent className="flex items-center justify-between gap-3 p-4">
          <p className="text-sm text-red-600">{error}</p><Button size="sm" variant="outline" onClick={load}>Tentar de novo</Button>
        </CardContent></Card>
      )}

      {loading ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : totals && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card><CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-1"><CardTitle className="text-xs font-medium text-muted-foreground">Investido (custo)</CardTitle><Wallet className="h-4 w-4 text-muted-foreground" /></CardHeader>
              <CardContent className="p-4 pt-0"><p className="truncate text-lg sm:text-2xl font-bold">{formatCurrency(totals.cost)}</p></CardContent></Card>
            <Card><CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-1"><CardTitle className="text-xs font-medium text-muted-foreground">Valor atual</CardTitle><TrendingUp className="h-4 w-4 text-muted-foreground" /></CardHeader>
              <CardContent className="p-4 pt-0"><p className="truncate text-lg sm:text-2xl font-bold">{formatCurrency(totals.value)}</p></CardContent></Card>
            <Card><CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-1"><CardTitle className="text-xs font-medium text-muted-foreground">Valorização</CardTitle>{totals.unrealized >= 0 ? <TrendingUp className="h-4 w-4 text-green-600" /> : <TrendingDown className="h-4 w-4 text-red-600" />}</CardHeader>
              <CardContent className="p-4 pt-0"><p className={cn("truncate text-lg sm:text-2xl font-bold", tone(totals.unrealized))}>{formatCurrency(totals.unrealized)}</p><p className={cn("text-xs", tone(totals.unrealized))}>{pct(totals.unrealizedPct)} sobre o custo</p></CardContent></Card>
            <Card><CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-1"><CardTitle className="text-xs font-medium text-muted-foreground">Dividendos recebidos</CardTitle><Coins className="h-4 w-4 text-muted-foreground" /></CardHeader>
              <CardContent className="p-4 pt-0"><p className="truncate text-lg sm:text-2xl font-bold">{formatCurrency(totals.dividends)}</p><p className="text-xs text-muted-foreground">12 meses: {formatCurrency(totals.dividends12m)} · yield s/ custo {totals.yieldOnCost12m.toFixed(2).replace(".", ",")}%</p></CardContent></Card>
          </div>

          {assets.length > 0 && (
            <Card><CardContent className="flex flex-wrap items-center justify-between gap-2 p-4">
              <div>
                <p className="text-sm font-medium">Resultado total</p>
                <p className="text-xs text-muted-foreground">valorização + lucro de vendas + dividendos</p>
              </div>
              <p className={cn("text-xl font-bold", tone(totals.total))}>{formatCurrency(totals.total)} <span className="text-sm">({pct(totals.totalPct)})</span></p>
            </CardContent></Card>
          )}

          {donutTotal > 0 && (
            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Distribuição da carteira</CardTitle></CardHeader>
                <CardContent className="grid items-center gap-4 sm:grid-cols-2">
                  <CategoryDonut data={donut} />
                  <ul className="space-y-2">
                    {donut.map((d) => (
                      <li key={d.name} className="flex items-center justify-between gap-2 text-sm">
                        <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ backgroundColor: d.color }} />{d.name}</span>
                        <span className="font-medium">{((d.value / donutTotal) * 100).toFixed(1).replace(".", ",")}%</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
              {contribData.length > 0 && (
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-base">Aportes acumulados</CardTitle><p className="text-xs text-muted-foreground">Quanto você colocou nos ativos ao longo do tempo (custo das compras menos o custo do que foi vendido).</p></CardHeader>
                  <CardContent><EvolutionChart data={contribData} hidden={hidden} name="Aportado" /></CardContent>
                </Card>
              )}
            </div>
          )}
        </>
      )}

      {/* Ativos */}
      {!loading && assets.length === 0 ? (
        <Card><CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <TrendingUp className="h-10 w-10 text-primary" />
          <p className="font-medium">Nenhum ativo cadastrado</p>
          <p className="max-w-xs text-sm text-muted-foreground">Cadastre ações, FIIs, ETFs, cripto ou renda fixa para acompanhar sua carteira.</p>
          <Button onClick={() => open("new")}>Cadastrar primeiro ativo</Button>
        </CardContent></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {assets.map((a) => {
            const age = daysAgo(a.priceUpdatedAt)
            return (
              <Card key={a.id} className={cn(a.quantity === 0 && "opacity-70")}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{a.ticker || a.name}</p>
                      {a.ticker && <p className="truncate text-xs text-muted-foreground">{a.name}</p>}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Badge variant="secondary">{TYPE_LABEL[a.type] || a.type}</Badge>
                      {a.quantity === 0 && <Badge variant="outline">Zerado</Badge>}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    <div><p className="text-xs text-muted-foreground">Quantidade</p><p className="font-medium">{a.quantity.toLocaleString("pt-BR", { maximumFractionDigits: 8 })}</p></div>
                    <div><p className="text-xs text-muted-foreground">Preço médio</p><p className="font-medium">{fmtPrice(a.avgPrice)}</p></div>
                    <div><p className="text-xs text-muted-foreground">Preço atual</p><p className="font-medium">{fmtPrice(a.currentPrice)}</p></div>
                    <div><p className="text-xs text-muted-foreground">Valor atual</p><p className="font-medium">{formatCurrency(a.value)}</p></div>
                    <div><p className="text-xs text-muted-foreground">Valorização</p><p className={cn("font-medium", tone(a.unrealized))}>{formatCurrency(a.unrealized)} ({pct(a.unrealizedPct)})</p></div>
                    <div><p className="text-xs text-muted-foreground">Proventos</p><p className="font-medium">{formatCurrency(a.dividends)}</p></div>
                  </div>
                  <p className={cn("text-xs", age !== null && age > 7 ? "text-amber-600" : "text-muted-foreground")}>
                    Preço {a.priceSource ? `(${a.priceSource})` : "informado por você"}
                    {a.priceUpdatedAt ? ` em ${fmtWhen(a.priceUpdatedAt)}` : " · sem data de atualização"}
                    {age !== null && age > 7 ? ` · desatualizado há ${age} dias` : ""}
                  </p>
                  {a.isMine && (
                    <div className="flex flex-wrap gap-1 border-t pt-2">
                      <button onClick={() => open("trade", a)} className="flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-primary active:bg-gray-100 dark:active:bg-gray-700"><ShoppingCart className="h-4 w-4" /> Compra/venda</button>
                      <button onClick={() => open("dividend", a)} className="flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-primary active:bg-gray-100 dark:active:bg-gray-700"><BadgeDollarSign className="h-4 w-4" /> Provento</button>
                      <button onClick={() => open("price", a)} className="flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm active:bg-gray-100 dark:active:bg-gray-700"><Pencil className="h-4 w-4" /> Preço</button>
                      <button onClick={() => loadHistory(a)} className="flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm active:bg-gray-100 dark:active:bg-gray-700"><History className="h-4 w-4" /> Histórico</button>
                      <button onClick={() => removeAsset(a)} aria-label={`Excluir ${a.ticker || a.name}`} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-gray-500 active:bg-gray-100 dark:active:bg-gray-700"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <InvestTools
        assets={held.map((a) => ({ id: a.id, name: a.name, ticker: a.ticker, quantity: a.quantity, currentPrice: a.currentPrice, priceUpdatedAt: a.priceUpdatedAt, priceSource: a.priceSource }))}
        portfolioValue={totals?.value || 0}
      />

      <p className="text-xs text-muted-foreground">
        Os preços vêm do que você informa ou, quando você atualiza as cotações, da brapi.dev (dados da B3, que podem ter atraso). A
        data e a fonte de cada preço aparecem no ativo. Este app não é recomendação de investimento.
      </p>

      {/* Novo ativo */}
      <Modal open={modal === "new"} onClose={() => setModal(null)} title="Novo ativo">
        <form onSubmit={submitNew} className="space-y-4">
          {formError && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</div>}
          <div className="space-y-1.5"><label className={label} htmlFor="n-name">Nome</label>
            <Input id="n-name" maxLength={120} placeholder="Ex: Petrobras PN" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={field} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><label className={label} htmlFor="n-type">Tipo</label>
              <Select id="n-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={field}>
                {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select></div>
            <div className="space-y-1.5"><label className={label} htmlFor="n-ticker">Ticker (opcional)</label>
              <Input id="n-ticker" maxLength={20} placeholder="PETR4" value={form.ticker} onChange={(e) => setForm({ ...form, ticker: e.target.value.toUpperCase() })} className={field} /></div>
            <div className="space-y-1.5"><label className={label} htmlFor="n-qty">Quantidade</label>
              <Input id="n-qty" inputMode="decimal" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className={field} /></div>
            <div className="space-y-1.5"><label className={label} htmlFor="n-avg">Preço médio pago (R$)</label>
              <Input id="n-avg" inputMode="decimal" value={form.avgPrice} onChange={(e) => setForm({ ...form, avgPrice: e.target.value })} className={field} /></div>
            <div className="space-y-1.5"><label className={label} htmlFor="n-cur">Preço atual (R$, opcional)</label>
              <Input id="n-cur" inputMode="decimal" value={form.currentPrice} onChange={(e) => setForm({ ...form, currentPrice: e.target.value })} className={field} /></div>
            <div className="space-y-1.5"><label className={label} htmlFor="n-date">Data da compra</label>
              <Input id="n-date" type="date" max={todayIso()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={field} /></div>
          </div>
          <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => setModal(null)} className="h-12 flex-1">Cancelar</Button>
            <Button type="submit" disabled={busy} className="h-12 flex-1">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Cadastrar</Button></div>
        </form>
      </Modal>

      {/* Compra / venda */}
      <Modal open={modal === "trade"} onClose={() => setModal(null)} title={`Compra ou venda — ${target?.ticker || target?.name || ""}`}>
        <form onSubmit={submitTrade} className="space-y-4">
          {formError && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</div>}
          <div className="grid grid-cols-2 gap-2">
            {([["buy", "Compra (aporte)"], ["sell", "Venda"]] as const).map(([k, l]) => (
              <button type="button" key={k} onClick={() => setTrade({ ...trade, type: k })} aria-pressed={trade.type === k}
                className={cn("min-h-[44px] rounded-lg border text-sm font-medium", trade.type === k ? "border-primary bg-primary/10 text-primary" : "text-gray-600")}>{l}</button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><label className={label} htmlFor="t-q">Quantidade</label>
              <Input id="t-q" inputMode="decimal" value={trade.quantity} onChange={(e) => setTrade({ ...trade, quantity: e.target.value })} className="h-12 text-lg" autoFocus /></div>
            <div className="space-y-1.5"><label className={label} htmlFor="t-p">Preço por unidade (R$)</label>
              <Input id="t-p" inputMode="decimal" value={trade.price} onChange={(e) => setTrade({ ...trade, price: e.target.value })} className="h-12 text-lg" /></div>
          </div>
          <div className="space-y-1.5"><label className={label} htmlFor="t-d">Data</label>
            <Input id="t-d" type="date" max={todayIso()} value={trade.date} onChange={(e) => setTrade({ ...trade, date: e.target.value })} className={field} /></div>
          {target && <p className="text-xs text-muted-foreground">Posição atual: {target.quantity.toLocaleString("pt-BR", { maximumFractionDigits: 8 })} a preço médio de {fmtPrice(target.avgPrice)}. O preço médio é recalculado a partir do histórico.</p>}
          <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => setModal(null)} className="h-12 flex-1">Cancelar</Button>
            <Button type="submit" disabled={busy} className="h-12 flex-1">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Registrar</Button></div>
        </form>
      </Modal>

      {/* Provento */}
      <Modal open={modal === "dividend"} onClose={() => setModal(null)} title={`Provento — ${target?.ticker || target?.name || ""}`}>
        <form onSubmit={submitDividend} className="space-y-4">
          {formError && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><label className={label} htmlFor="d-a">Valor recebido (R$)</label>
              <Input id="d-a" inputMode="decimal" value={div.amount} onChange={(e) => setDiv({ ...div, amount: e.target.value })} className="h-12 text-lg" autoFocus /></div>
            <div className="space-y-1.5"><label className={label} htmlFor="d-k">Tipo</label>
              <Select id="d-k" value={div.kind} onChange={(e) => setDiv({ ...div, kind: e.target.value })} className="h-12">
                {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select></div>
          </div>
          <div className="space-y-1.5"><label className={label} htmlFor="d-d">Data do recebimento</label>
            <Input id="d-d" type="date" max={todayIso()} value={div.date} onChange={(e) => setDiv({ ...div, date: e.target.value })} className={field} /></div>
          <div className="space-y-1.5"><label className={label} htmlFor="d-n">Observação (opcional)</label>
            <Input id="d-n" maxLength={200} value={div.notes} onChange={(e) => setDiv({ ...div, notes: e.target.value })} className={field} /></div>
          <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => setModal(null)} className="h-12 flex-1">Cancelar</Button>
            <Button type="submit" disabled={busy} className="h-12 flex-1">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Registrar</Button></div>
        </form>
      </Modal>

      {/* Preço manual */}
      <Modal open={modal === "price"} onClose={() => setModal(null)} title={`Preço atual — ${target?.ticker || target?.name || ""}`}>
        <form onSubmit={submitPrice} className="space-y-4">
          {formError && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</div>}
          <div className="space-y-1.5"><label className={label} htmlFor="p-v">Preço por unidade (R$)</label>
            <Input id="p-v" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className="h-12 text-lg" autoFocus /></div>
          <p className="text-xs text-muted-foreground">Fica registrado como informado por você, com a data e hora de agora.</p>
          <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => setModal(null)} className="h-12 flex-1">Cancelar</Button>
            <Button type="submit" disabled={busy} className="h-12 flex-1">Salvar</Button></div>
        </form>
      </Modal>

      {/* Histórico */}
      <Modal open={modal === "history"} onClose={() => setModal(null)} title={`Histórico — ${target?.ticker || target?.name || ""}`}>
        <div className="space-y-4">
          {formError && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</div>}
          {!history ? <Skeleton className="h-24 w-full" /> : (
            <>
              <div>
                <p className="mb-1 text-sm font-medium">Compras e vendas</p>
                {history.trades.length === 0 ? <p className="text-sm text-muted-foreground">Sem operações registradas. A posição atual foi informada no cadastro.</p> : (
                  <ul className="divide-y rounded-lg border">
                    {history.trades.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2 p-2 pl-3 text-sm">
                        <span><span className={cn("font-medium", t.type === "buy" ? "text-green-600" : "text-red-600")}>{t.type === "buy" ? "Compra" : "Venda"}</span> · {t.quantity.toLocaleString("pt-BR", { maximumFractionDigits: 8 })} × {fmtPrice(t.price)}<br /><span className="text-xs text-muted-foreground">{formatDate(t.date)}</span></span>
                        <button onClick={() => removeTrade(t.id)} aria-label="Excluir operação" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-500 active:bg-gray-100"><Trash2 className="h-4 w-4" /></button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <p className="mb-1 text-sm font-medium">Proventos</p>
                {history.dividends.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum provento registrado.</p> : (
                  <ul className="divide-y rounded-lg border">
                    {history.dividends.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-2 p-2 pl-3 text-sm">
                        <span><span className="font-medium">{KIND_LABEL[d.kind] || d.kind}</span> · {formatCurrency(d.amount)}<br /><span className="text-xs text-muted-foreground">{formatDate(d.date)}{d.notes ? ` · ${d.notes}` : ""}</span></span>
                        <button onClick={() => removeDividend(d.id)} aria-label="Excluir provento" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-500 active:bg-gray-100"><Trash2 className="h-4 w-4" /></button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
          <Button variant="outline" onClick={() => setModal(null)} className="h-12 w-full">Fechar</Button>
        </div>
      </Modal>
    </div>
  )
}
