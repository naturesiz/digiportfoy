import type { CpiLookup } from './cpi'
import { NO_CATEGORY } from './expenses'
import type { MonthRate } from './market'
import { shiftMonth, type MonthResult } from './months'
import type { ExpenseMonth } from './plans'
import { computePositions, type Unit } from './positions'
import type { Account, Asset, Transaction } from './types'

export type FlowKey = 'start' | 'salary' | 'extra' | 'gain' | 'fx' | 'gap' | 'expenses' | 'aside' | 'loss' | 'inflation'
export interface FlowItem { key: FlowKey; value: number; /** Maaşın gidere harcanmayan kısmı. */ saved?: number }
export interface WealthFlow {
  sources: FlowItem[]; losses: FlowItem[]
  /** Kaynakların toplamı; azaltan etkilerle dönem sonu portföyünün toplamına eşittir. */
  gross: number; close: number
  first: string; last: string; months: number
  salary: number; expenses: number; invest: number
  /** Ay kayıtlarının birbirine bağlanmadığı aylar ve net tutarları. */
  breaks: string[]
  /** Enflasyon görünümünde, endeksi yayınlanmadığı için alınmayan aylar. */
  dropped: string[]
}

/** Bir ayın kuru: TL görünümde ay sonu ve ay ortalaması, dolarda ikisi de 1. */
export interface FlowRates { end: (month: string) => number | null; average: (month: string) => number | null }
export const DOLLAR: FlowRates = { end: () => 1, average: () => 1 }

/**
 * Servetin kaynakları ve onu azaltanlar: başlangıç + maaş + dışarıdan gelen + kazançlı aylar =
 * gider + kayıplı aylar + dönem sonu portföyü. `results` dolardır; TL'de akışlar kendi ayının ortalama,
 * bakiyeler ay sonu kuruyla çevrilir ve kurun etkisi ayrı bir kalem olur. `prices` verilirse her tutar
 * endeksi bilinen son ayın parasına taşınır; açılış bakiyesinin aydan aya kaybı enflasyon kalemidir.
 */
export function wealthFlow(results: MonthResult[], rates: FlowRates, prices: CpiLookup | null = null): WealthFlow | null {
  let list = results
  const index = (m: string) => prices!(m)?.value ?? null
  if (prices) { const cut = results.findIndex(r => index(r.month) === null); if (cut >= 0) list = results.slice(0, cut) }
  const first = list[0], last = list.at(-1)
  if (!first || !last) return null
  const before = shiftMonth(first.month, -1), base = prices ? index(last.month)! : 1
  if (prices && index(before) === null) return null
  const real = (m: string) => prices ? base / index(m)! : 1
  const sum = { start: 0, salary: 0, saved: 0, extra: 0, gain: 0, fx: 0, gap: 0, expenses: 0, aside: 0, loss: 0, inflation: 0 }, breaks: string[] = []
  let previous = { month: before, close: first.open }
  for (const r of list) {
    const flow = rates.average(r.month), end = rates.end(r.month), open = rates.end(previous.month) ?? end
    if (flow === null || end === null || open === null) return null
    const k = flow * real(r.month), salary = r.record.salary ?? 0, expenses = r.record.expenses ?? 0, invest = r.record.statedReturn ?? r.result
    // Portföye giren para maaştan artandan çoksa kalanı dışarıdan gelmiş, azsa portföyün dışında kalmıştır.
    const outside = r.contribution - r.withdrawal - (salary - expenses), gap = r.close - previous.close - (r.contribution - r.withdrawal) - invest
    if (r === first) sum.start = previous.close * open * real(previous.month)
    sum.salary += salary * k; sum.expenses += expenses * k; sum.saved += Math.max(0, salary - expenses) * k
    if (outside > 0) sum.extra += outside * k; else sum.aside -= outside * k
    if (invest > 0) sum.gain += invest * k; else sum.loss -= invest * k
    sum.gap += gap * k
    if (Math.abs(gap) > 1) breaks.push(r.month)
    sum.inflation += previous.close * open * (real(previous.month) - real(r.month))
    // Akışlar ortalama, bakiyeler ay sonu kuruyla çevrilince kalan fark kurun etkisidir.
    sum.fx += (r.close * end - previous.close * open - (r.close - previous.close) * flow) * real(r.month)
    previous = { month: r.month, close: r.close }
  }
  const item = (key: FlowKey, value: number): FlowItem[] => value >= 0.5 ? [{ key, value }] : []
  const sources = [...item('start', sum.start), ...item('salary', sum.salary).map(i => ({ ...i, saved: sum.saved })), ...item('extra', sum.extra), ...item('gain', sum.gain), ...item('fx', sum.fx), ...item('inflation', -sum.inflation), ...item('gap', sum.gap)]
  const losses = [...item('expenses', sum.expenses), ...item('loss', sum.loss), ...item('fx', -sum.fx), ...item('inflation', sum.inflation), ...item('aside', sum.aside), ...item('gap', -sum.gap)]
  return {
    sources, losses, gross: sources.reduce((s, i) => s + i.value, 0), close: last.close * rates.end(last.month)!, first: first.month, last: last.month, months: list.length,
    salary: sum.salary, expenses: sum.expenses, invest: sum.gain - sum.loss, breaks, dropped: results.slice(list.length).map(r => r.month),
  }
}

export interface ClassShare { name: string; value: number }
/** Ay sonundaki portföyün hesap sınıflarına dağılımı; mülk girmez. */
export function classShares(month: MonthResult, accounts: Account[], property: ReadonlySet<string>, rate: number): ClassShare[] {
  const names = new Map(accounts.map(a => [a.id, a.assetClass])), groups = new Map<string, number>()
  for (const r of month.rows) if (!property.has(r.accountId)) { const name = names.get(r.accountId) ?? 'Diğer'; groups.set(name, (groups.get(name) ?? 0) + r.close * rate) }
  return [...groups].map(([name, value]) => ({ name, value })).filter(c => c.value >= 0.5).sort((a, b) => b.value - a.value)
}

export interface Holding { asset: Asset; value: number; cost: number | null; /** Alış aylarından bu yana enflasyonla büyütülmüş maliyet. */ realCost: number | null }
/** Bir sınıftaki hesapların elindeki ürünler, bugünkü fiyatlarla. `prices` verilirse maliyet son endeks ayının parasıyla da bulunur. */
export function classHoldings(name: string, data: { accounts: Account[]; assets: Asset[]; transactions: Transaction[] }, unit: Unit, usdTry: number | null, prices: CpiLookup | null): Holding[] {
  const ids = new Set(data.accounts.filter(a => a.assetClass === name).map(a => a.id)), own = data.transactions.filter(t => ids.has(t.accountId))
  const base = prices && own.length ? latest(prices, own.reduce((m, t) => t.date < m ? t.date : m, own[0]!.date).slice(0, 7)) : null
  // Son endeksten sonra alınanın maliyeti zaten bugünün parasıdır; endeksi hiç bilinmeyen eski alış reel maliyeti boş bırakır.
  const scale = (t: Transaction) => { const month = t.date.slice(0, 7); if (month >= base!.month) return 1; const at = prices!(month)?.value; return at ? base!.value / at : NaN }
  const real = base ? new Map(computePositions(own.map(t => { const f = scale(t); return { ...t, price: t.price * f, fee: t.fee * f } }), data.assets, unit, undefined, usdTry).map(p => [p.asset.id, p.cost])) : null
  return computePositions(own, data.assets, unit, undefined, usdTry).flatMap(p => p.quantity > 0 && p.value !== null ? [{ asset: p.asset, value: p.value, cost: p.cost, realCost: real?.get(p.asset.id) ?? null }] : []).sort((a, b) => b.value - a.value)
}
/** Verilen aydan sonraki kırk yılın yayınlanmış en son endeksi. */
function latest(prices: CpiLookup, from: string) {
  let found: { month: string; value: number } | null = null
  for (let m = from, i = 0; i < 480; m = shiftMonth(m, 1), i++) { const p = prices(m); if (p && !p.estimated) found = { month: m, value: p.value } }
  return found
}

export interface CardFlow { gross: number; refunds: number; net: number; categories: ClassShare[]; count: number; /** Ekstresi olan ay sayısı. */ months: number }
/** Dönemin kart harcamaları: en büyük yedi kategori ve kalanı, iadeler ayrı. TL tutarlar dolarda ayın ortalama kuruyla bölünür. */
export function cardFlow(expenses: ExpenseMonth[], months: string[], unit: Unit, rates: Readonly<Record<string, MonthRate>>, prices: CpiLookup | null, size = 7): CardFlow | null {
  const wanted = new Set(months), base = prices ? prices(months.at(-1) ?? '')?.value : 1, groups = new Map<string, number>()
  let gross = 0, refunds = 0, count = 0, filled = 0
  for (const m of expenses) {
    if (!wanted.has(m.month)) continue
    const rows = m.rows.filter(r => r.kind === 'spend'), rate = unit === 'TRY' ? 1 : rates[m.month]?.average, at = prices ? prices(m.month)?.value : 1
    if (!rows.length) continue
    if (!rate || !base || !at) return null
    filled++
    for (const r of rows) {
      const v = r.amount / rate * base / at
      if (v < 0) { refunds -= v; continue }
      gross += v; count++
      const name = r.category ?? NO_CATEGORY; groups.set(name, (groups.get(name) ?? 0) + v)
    }
  }
  if (gross <= 0) return null
  const list = [...groups].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value), rest = list.slice(size)
  return { gross, refunds, net: gross - refunds, count, months: filled, categories: rest.length > 1 ? [...list.slice(0, size), { name: 'Diğer kategoriler', value: rest.reduce((s, c) => s + c.value, 0) }] : list }
}
