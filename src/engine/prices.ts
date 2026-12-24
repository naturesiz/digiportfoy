import type { Asset, Month } from './types'

/** Yeni güne yeni fiyat yazılırken eskisi `previous` olur; aynı gün düzeltilen fiyat öncekini silmez. */
export function withPrevious(next: Asset, old: Asset | undefined): Asset {
  if (!old) return next
  if (next.currency !== old.currency || next.price === null) return { ...next, previous: null }
  const moved = old.price !== null && old.priceDate !== null && next.priceDate !== null && next.priceDate > old.priceDate
  return { ...next, previous: moved ? { price: old.price!, date: old.priceDate! } : old.previous ?? null }
}

export interface PriceChange { rate: number; since: string }
/** Son fiyatın ondan önceki bilinen fiyata göre değişimi: elle yazılan önceki fiyat ya da ay kapanışındaki fiyat, hangisi yeniyse. */
export function lastChange(asset: Asset, months: Month[]): PriceChange | null {
  const { price, priceDate } = asset
  if (price === null || !priceDate) return null
  const known = months.filter(m => m.month < priceDate.slice(0, 7)).flatMap(m => m.prices.filter(p => p.assetId === asset.id).map(p => ({ price: p.price, date: monthEnd(m.month) })))
  if (asset.previous && asset.previous.date < priceDate) known.push(asset.previous)
  const before = known.filter(p => p.price > 0).sort((a, b) => b.date.localeCompare(a.date))[0]
  return before ? { rate: price / before.price - 1, since: before.date } : null
}
const monthEnd = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10)
