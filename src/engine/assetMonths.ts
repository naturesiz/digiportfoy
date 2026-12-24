import { shiftMonth } from './months'
import { computePositions, factor, type Position, type Unit } from './positions'
import type { Asset, Month, Transaction } from './types'

export interface AssetMonth {
  position: Position
  /** Önceki ay sonu değeri; ay başında elde yoksa 0, fiyatı yazılmamışsa null. */
  previousValue: number | null
  bought: number | null
  sold: number | null
  /** Ay sonu değeri − önceki değer − alışlar + satışlar. */
  change: number | null
  changeRate: number | null
  income: number | null
  /** O ay işlem gördü mü. */
  active: boolean
}

/** Ay sonunda eldeki (ya da o ay işlem gören) her ürünün aylık ve alıştan bugüne sonucu. */
export function assetMonths(month: Month, months: Month[], transactions: Transaction[], assets: Asset[], unit: Unit): AssetMonth[] {
  const previousKey = shiftMonth(month.month, -1)
  const previous = months.find(m => m.month === previousKey)
  const at = (key: string, record: Month | undefined) => computePositions(
    transactions.filter(t => t.date.slice(0, 7) <= key), assets, unit,
    new Map(record?.prices.map(p => [p.assetId, p])), record?.usdTry ?? null,
  )
  const before = at(previousKey, previous)
  return at(month.month, month).map((position, i) => {
    const moves = transactions.filter(t => t.assetId === position.asset.id && t.date.startsWith(month.month))
    let bought = 0, sold = 0, income = 0
    for (const t of moves) {
      const f = factor(t, unit) ?? NaN
      if (t.type === 'buy') bought += (t.quantity * t.price + t.fee) * f
      if (t.type === 'sell') sold += (t.quantity * t.price - t.fee) * f
      if (t.type === 'income') income += (t.quantity * t.price - t.fee) * f
    }
    const known = (n: number) => Number.isNaN(n) ? null : n
    const previousValue = before[i]!.value
    // Devir ayında ürünün ay başındaki değeri bilinmez.
    const comparable = !moves.some(t => t.type === 'snapshot') && !position.issues.length
    const change = comparable && position.value !== null && previousValue !== null
      ? known(position.value - previousValue - bought + sold) : null
    const base = (previousValue ?? 0) + bought
    return {
      position, previousValue, bought: known(bought), sold: known(sold), income: known(income),
      change, changeRate: change !== null && base > 0 ? change / base : null, active: moves.length > 0,
    }
  }).filter(r => r.position.quantity > 0 || r.active)
}
