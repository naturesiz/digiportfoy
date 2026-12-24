import { createContext, useContext, useMemo } from 'react'
import { liraMonths, type LiraRates } from '../engine/lira'
import { rateOn, usdTryRates } from '../engine/market'
import { computeMonths, propertyIds, type MonthResult } from '../engine/months'
import type { Unit } from '../engine/positions'
import { signedUsd, usd } from '../engine/numbers'
import type { Data } from '../db/repo'
import { usePrivacy } from './privacy'
import { useRates } from './rates'

export interface AppData extends Data {
  /** Dolar olarak ay kapanışları; oranlar, skor ve planlar bunlarla hesaplanır. */
  results: MonthResult[]
  /** Aynı kapanışlar, seçilen para biriminde. */
  view: MonthResult[]
  lira: LiraRates | null
  /** Son kapanışın kuru. */
  closeRate: number | null
  meta: Map<string, unknown>
  /** Bugünün kuru. */
  usdTry: number | null
  unit: Unit
  /** Tutarlar gizli mi; değişince bütün ekranlar yeniden yazılır. */
  hidden: boolean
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
  const daily = useRates(), hidden = usePrivacy(s => s.hidden)
  return useMemo(() => {
    if (!data || !meta) return null
    const map = new Map(meta.map(m => [m.key, m.value]))
    const property = propertyIds(data.accounts), results = computeMonths(data.months, property), today = localToday(), last = results.at(-1)
    const lira = liraMonths(data.months, usdTryRates), unit = map.get('unit') === 'TRY' ? 'TRY' : 'USD'
    const rate = map.get('usdTry')
    return {
      ...data, accounts: data.accounts.toSorted((a, b) => a.name.localeCompare(b.name, 'tr')), results, meta: map, today, unit, hidden,
      view: unit === 'TRY' && lira ? computeMonths(lira.months, property) : results, lira: lira?.rates ?? null, closeRate: last && lira ? lira.rates.end(last.month) : null,
      usdTry: rateOn(daily, today)?.rate ?? (typeof rate === 'number' ? rate : results.findLast(r => r.record.usdTry)?.record.usdTry ?? null),
    }
  }, [data, meta, daily, hidden])
}

/** Dolar olarak hesaplanan bir tutarı seçilen para biriminde yazar. Kur verilmezse son kapanışın kuru kullanılır. */
export function useShow() {
  const { unit, closeRate, usdTry } = useData()
  const fallback = closeRate ?? usdTry
  const convert = (v: number, rate = fallback) => unit === 'USD' ? v : rate ? v * rate : null
  const write = (format: (v: number) => string) => (v: number, rate?: number | null) => {
    const n = convert(v, rate ?? fallback)
    return n === null ? '–' : inUnit(format(n), unit)
  }
  return { unit, convert, show: write(v => usd(v)), signed: write(v => signedUsd(v)) }
}
const inUnit = (text: string, unit: Unit) => unit === 'TRY' ? text.replace('$', '₺') : text
/** Zaten seçilen para biriminde olan tutar. */
export const amount = (v: number, unit: Unit, digits = 0) => inUnit(usd(v, digits), unit)
export const signedAmount = (v: number, unit: Unit) => inUnit(signedUsd(v), unit)

const monthFormat = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const shortFormat = new Intl.DateTimeFormat('tr-TR', { month: 'short', year: '2-digit', timeZone: 'UTC' })
const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const monthName = (m: string) => monthFormat.format(new Date(m + '-01T12:00:00Z'))
export const shortMonth = (m: string) => shortFormat.format(new Date(m + '-01T12:00:00Z'))
export const dateName = (d: string) => dateFormat.format(new Date(d + 'T12:00:00Z'))
