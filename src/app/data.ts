import { createContext, useContext, useMemo } from 'react'
import { computeMonths, propertyIds, type MonthResult } from '../engine/months'
import type { Unit } from '../engine/positions'
import type { Data } from '../db/repo'

export interface AppData extends Data {
  results: MonthResult[]
  meta: Map<string, unknown>
  usdTry: number | null
  unit: Unit
  today: string
}
export const DataContext = createContext<AppData | null>(null)

export function useData(): AppData {
  const data = useContext(DataContext)
  if (!data) throw new Error('Veri hazır değil')
  return data
}

export function localToday(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function useAppData(data: Data | undefined, meta: Array<{ key: string; value: unknown }> | undefined): AppData | null {
  return useMemo(() => {
    if (!data || !meta) return null
    const map = new Map(meta.map(m => [m.key, m.value]))
    const results = computeMonths(data.months, propertyIds(data.accounts))
    const rate = map.get('usdTry')
    return {
      ...data, accounts: data.accounts.toSorted((a, b) => a.name.localeCompare(b.name, 'tr')), results, meta: map, today: localToday(),
      usdTry: typeof rate === 'number' ? rate : results.findLast(r => r.record.usdTry)?.record.usdTry ?? null,
      unit: map.get('unit') === 'TRY' ? 'TRY' : 'USD',
    }
  }, [data, meta])
}

const monthFormat = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const shortFormat = new Intl.DateTimeFormat('tr-TR', { month: 'short', year: '2-digit', timeZone: 'UTC' })
const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const monthName = (m: string) => monthFormat.format(new Date(m + '-01T12:00:00Z'))
export const shortMonth = (m: string) => shortFormat.format(new Date(m + '-01T12:00:00Z'))
export const dateName = (d: string) => dateFormat.format(new Date(d + 'T12:00:00Z'))
