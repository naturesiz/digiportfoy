import type { BudgetItem, BudgetKind } from '../engine/budget'
import { plain } from '../engine/numbers'

export const LONG = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
export const SHORT = LONG.map(m => m.slice(0, 3))
export const yearMonths = (year: string) => LONG.map((_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
export const pct = (v: number | null) => v === null ? '–' : '%' + plain(v * 100, 0)

export const KINDS: Record<BudgetKind, string> = { income: 'Gelir', expense: 'Gider', saving: 'Birikim' }
export const sign = (item: Pick<BudgetItem, 'currency'>) => item.currency === 'TRY' ? '₺' : '$'

/** Yeni kullanıcı için hazır kalemler; adları sonradan değiştirilebilir. */
const STARTERS: Array<[BudgetKind, string, BudgetItem['source']]> = [
  ['income', 'Maaş', null], ['income', 'İkramiye ve prim', null], ['expense', 'Kredi kartı', 'card'], ['expense', 'Kredi taksiti', 'loan'], ['expense', 'Konut ve aidat', null], ['expense', 'Faturalar', null],
  ['expense', 'Okul', null], ['expense', 'Nakit', null], ['expense', 'Diğer', null], ['saving', 'Yatırım', null], ['saving', 'Emeklilik', null],
]
export const starterItems = (): BudgetItem[] => STARTERS.map(([kind, name, source], order) => ({ id: crypto.randomUUID(), name, kind, currency: 'TRY', source, order, updatedAt: Date.now() }))
