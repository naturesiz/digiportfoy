import type { Asset, Transaction } from './types'

export type Unit = 'USD' | 'TRY'

export interface Position {
  asset: Asset
  quantity: number
  /** Seçilen para biriminde. TL için bir işlemin günlük kuru yazılmamışsa null. */
  cost: number | null
  /** Kalan ürünün birim maliyeti. Satış bu değeri değiştirmez. */
  average: number | null
  value: number | null
  unrealised: number | null
  unrealisedRate: number | null
  realised: number | null
  /** Temettü ve benzeri gelir; toplama girer, ayrıca da gösterilir. */
  income: number | null
  /** Eldeki + satılan + temettü. */
  total: number | null
  issues: string[]
}

export interface PricePoint { price: number; fx: number }

const DUST = 1e-8

/** Tarih sırası; aynı günün devir kaydı gün sonu durumudur, o günün işlemlerinden sonra gelir. */
export function byDate(a: Transaction, b: Transaction) {
  return a.date.localeCompare(b.date)
    || Number(a.type === 'snapshot') - Number(b.type === 'snapshot')
    || a.seq - b.seq || a.id.localeCompare(b.id)
}

/** İşlemin kendi parasından seçilen birime çeviren çarpan. TL, işlem gününün kuruyla bulunur. */
export function factor(t: Transaction, unit: Unit): number | null {
  if (unit === 'USD') return 1 / t.fx
  if (t.currency === 'TRY') return 1
  return t.usdTry === null ? null : t.usdTry / t.fx
}

export const currentPrices = (assets: Asset[]) =>
  new Map(assets.flatMap(a => a.price === null ? [] : [[a.id, { price: a.price, fx: a.priceFx }] as const]))

/**
 * Ağırlıklı ortalama maliyet. Alış komisyonu maliyete eklenir, satış komisyonu
 * hasılattan düşer. Devir kaydı adet ve maliyeti o gün için yeniden kurar.
 */
export function computePositions(
  transactions: Transaction[], assets: Asset[], unit: Unit = 'USD',
  prices: ReadonlyMap<string, PricePoint> = currentPrices(assets), usdTry: number | null = null,
): Position[] {
  // Bilinmeyen kur NaN olarak taşınır ve yalnız ilgili ürünü etkiler; sonda null olur.
  const state = new Map(assets.map(a => [a.id, { quantity: 0, cost: 0, realised: 0, income: 0, issues: [] as string[] }]))
  for (const t of [...transactions].sort(byDate)) {
    const s = t.assetId ? state.get(t.assetId) : undefined
    if (!s) continue
    const f = factor(t, unit) ?? NaN
    const gross = t.quantity * t.price * f
    const fee = t.fee * f
    if (t.type === 'buy') {
      s.quantity += t.quantity
      s.cost += gross + fee
    } else if (t.type === 'snapshot') {
      s.quantity = t.quantity
      s.cost = gross + fee
    } else if (t.type === 'income') {
      s.income += gross - fee
    } else if (t.type === 'sell') {
      const sold = Math.min(t.quantity, s.quantity)
      if (t.quantity - s.quantity > Math.max(DUST, t.quantity * 1e-9)) {
        s.issues.push(`${t.date}: elde olandan fazla satış (${t.quantity} satıldı, ${s.quantity} vardı)`)
      }
      const cost = s.quantity > 0 ? s.cost * sold / s.quantity : 0
      // Fazla satılan kısmın maliyeti bilinmediği için kâra katılmaz.
      s.realised += (t.quantity > 0 ? gross * sold / t.quantity : 0) - fee - cost
      s.quantity -= sold
      s.cost -= cost
    }
    if (s.quantity <= DUST) { s.quantity = 0; s.cost = 0 }
  }
  const known = (n: number) => Number.isNaN(n) ? null : n
  return assets.map(asset => {
    const s = state.get(asset.id)!
    const p = prices.get(asset.id)
    const f = unit === 'USD' ? p && 1 / p.fx : asset.currency === 'TRY' ? 1 : p && usdTry ? usdTry / p.fx : undefined
    const value = s.quantity === 0 ? 0 : p && f ? s.quantity * p.price * f : null
    const cost = known(s.cost)
    const unrealised = value === null || cost === null ? null : value - cost
    return {
      asset, quantity: s.quantity, cost,
      average: s.quantity && cost !== null ? cost / s.quantity : null,
      value, unrealised,
      unrealisedRate: unrealised === null || !cost || cost <= 0 ? null : unrealised / cost,
      total: unrealised === null ? null : known(unrealised + s.realised + s.income),
      realised: known(s.realised), income: known(s.income), issues: s.issues,
    }
  })
}

export function totals(positions: Position[]) {
  const open = positions.filter(p => p.quantity > 0)
  const priced = open.filter(p => p.unrealised !== null)
  const cost = priced.reduce((sum, p) => sum + p.cost!, 0)
  const value = priced.reduce((sum, p) => sum + p.value!, 0)
  const add = (key: 'realised' | 'income') => positions.reduce((sum, p) => sum + (p[key] ?? 0), 0)
  return {
    // Fiyatı ya da kuru eksik ürünler toplamlara girmez; ekranda sayısı söylenir.
    count: open.length, missing: open.length - priced.length, cost, value,
    unrealised: value - cost,
    // Toplam oran toplam maliyete göredir; ürün yüzdelerinin toplamı değildir.
    unrealisedRate: cost > 0 ? (value - cost) / cost : null,
    realised: add('realised'), income: add('income'),
    unknown: positions.filter(p => p.realised === null || p.income === null).length,
  }
}

/** Hesaptaki ürünlerin değeri. Fiyatı ya da alışı eksik ürün varsa null; hiç ürünü olmayan hesap listede yoktur. */
export function accountValues(transactions: Transaction[], assets: Asset[], prices?: ReadonlyMap<string, PricePoint>, unit: Unit = 'USD', usdTry: number | null = null): Map<string, number | null> {
  const ids = new Set(transactions.filter(t => t.assetId).map(t => t.accountId))
  return new Map([...ids].flatMap(id => {
    const positions = computePositions(transactions.filter(t => t.accountId === id), assets, unit, prices, usdTry)
    if (positions.some(p => p.issues.length)) return [[id, null] as const]
    const open = positions.filter(p => p.quantity > 0)
    if (!open.length) return []
    return [[id, open.every(p => p.value !== null) ? open.reduce((sum, p) => sum + p.value!, 0) : null] as const]
  }))
}
