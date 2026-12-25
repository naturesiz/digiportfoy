import { byDate, computePositions, factor, type Unit } from './positions'
import type { Asset, Month, Transaction } from './types'

export interface Tally { count: number; sum: number }
export interface PeriodReport {
  deposit: Tally; withdraw: Tally; buy: Tally; sell: Tally; income: Tally
  fees: number
  /** Dönemdeki satışların kâr ya da zararı; bir ürünün maliyeti bilinmiyorsa null. */
  realised: number | null
  /** O günkü kuru yazılmadığı için toplamlara giremeyen kayıt. */
  unknown: number
}

/** İki gün arasındaki (ikisi de dahil) para giriş çıkışı, alım satım, komisyon ve temettü. */
export function periodReport(transactions: Transaction[], assets: Asset[], from: string, to: string, unit: Unit): PeriodReport {
  const tally = (): Tally => ({ count: 0, sum: 0 })
  const r: PeriodReport = { deposit: tally(), withdraw: tally(), buy: tally(), sell: tally(), income: tally(), fees: 0, realised: 0, unknown: 0 }
  for (const t of transactions) {
    if (t.date < from || t.date > to || t.type === 'transfer' || t.type === 'snapshot') continue
    const f = factor(t, unit), k = r[t.type]
    k.count++
    if (f === null) { r.unknown++; continue }
    k.sum += t.quantity * t.price * f; r.fees += t.fee * f
  }
  const until = (last: (date: string) => boolean) => computePositions(transactions.filter(t => last(t.date)), assets, unit)
  const before = until(d => d < from), after = until(d => d <= to)
  for (const [i, p] of after.entries()) {
    const old = before[i]!.realised
    if (p.realised === null || old === null) { r.realised = null; break }
    r.realised! += p.realised - old
  }
  return r
}

export interface Twin { cost: number; value: number }
/**
 * Üründe duran para, aynı günlerde endekse konsaydı bugün kaç dolar olurdu? Satışta endeksten de aynı oranda çıkılır.
 * Ürün de endeks de dolarla ölçülür; temettü ikisinde de sayılmaz.
 */
export function indexTwin(transactions: Transaction[], assetId: string, index: (date: string) => number | null, today: string): Twin | null {
  let quantity = 0, cost = 0, units = 0
  for (const t of transactions.filter(t => t.assetId === assetId && t.type !== 'income').sort(byDate)) {
    if (t.type === 'sell') {
      const left = quantity > 0 ? Math.max(0, 1 - t.quantity / quantity) : 0
      quantity = Math.max(0, quantity - t.quantity); cost *= left; units *= left
      continue
    }
    // Devirde alış günleri bilinmez; o ürün karşılaştırılamaz.
    if (t.type === 'snapshot') return null
    const level = index(t.date), paid = (t.quantity * t.price + t.fee) / t.fx
    if (!level) return null
    quantity += t.quantity; cost += paid; units += paid / level
  }
  const now = index(today)
  return quantity > 1e-8 && now ? { cost, value: units * now } : null
}

export interface PriceStep { date: string; price: number; type: 'buy' | 'sell' | null }
const monthEnd = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10)

/** Ürünün bilinen bütün fiyatları gün sırasıyla: alım satımlar, ay kapanışları ve son fiyat. `usdTry` ay sonu kurudur. */
export function priceSteps(asset: Asset, transactions: Transaction[], months: Month[], unit: Unit, usdTry: (month: string) => number | null, now: number | null): PriceStep[] {
  const list = new Map<string, PriceStep>()
  const add = (date: string, price: number | null, type: PriceStep['type'] = null) => { if (price !== null && price > 0) list.set(date, { date, price, type: type ?? list.get(date)?.type ?? null }) }
  const rate = (fx: number, lira: number | null) => unit === 'USD' ? 1 / fx : asset.currency === 'TRY' ? 1 : lira ? lira / fx : null
  const times = (price: number, f: number | null) => f === null ? null : price * f
  for (const m of months) for (const p of m.prices) if (p.assetId === asset.id) add(monthEnd(m.month), times(p.price, rate(p.fx, usdTry(m.month))))
  for (const t of transactions.filter(t => t.assetId === asset.id && (t.type === 'buy' || t.type === 'sell')).sort(byDate)) add(t.date, times(t.price, factor(t, unit)), t.type as 'buy' | 'sell')
  if (asset.price !== null && asset.priceDate) add(asset.priceDate, times(asset.price, rate(asset.priceFx, now)))
  return [...list.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/** Aylara göre alış, satış ve temettü tutarları; işlemsiz ay da listede durur. */
export function bySpan(transactions: Transaction[], unit: Unit, length: 4 | 7) {
  const rows = new Map<string, [number, number, number]>(), at = { buy: 0, sell: 1, income: 2 } as const
  let unknown = 0
  for (const t of transactions) {
    if (t.type !== 'buy' && t.type !== 'sell' && t.type !== 'income') continue
    const f = factor(t, unit)
    if (f === null) { unknown++; continue }
    const key = t.date.slice(0, length), row = rows.get(key) ?? [0, 0, 0]
    row[at[t.type]] += t.quantity * t.price * f; rows.set(key, row)
  }
  return { rows, unknown }
}
