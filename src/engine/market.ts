import nasdaq from '../data/nasdaq.json'
import tcmb from '../data/tcmb.json'
import { cpiLookup } from './cpi'
import { shiftMonth } from './months'

export interface MonthRate { average: number; end: number }

/** TCMB döviz satış kuru: ayın ortalaması ve son iş günü. Ay bitmeden yayınlanmaz. */
export const usdTryRates: Readonly<Record<string, MonthRate>> = tcmb.usdTry
export interface DayRate { date: string; rate: number }
/** O günün kuru; tatilde ya da bülten henüz çıkmadıysa ondan önceki son iş gününün kuru. */
export function rateOn(rates: Readonly<Record<string, number>>, date: string): DayRate | null {
  for (let back = 0, t = Date.parse(date); back <= 12 && !Number.isNaN(t); back++, t -= 864e5) {
    const day = new Date(t).toISOString().slice(0, 10), rate = rates[day]
    if (rate) return { date: day, rate }
  }
  return null
}

/** Nasdaq Composite'in aylık değişimi, 0,01 = %1. */
export const nasdaqChange = (month: string): number | null => {
  const value = (nasdaq.months as Record<string, number>)[month]
  return value === undefined ? null : value / 100
}

/** Aylık yüzdeleri birbirinin üstüne işletir; ilk aydan önceki ay 100'dür. */
export function chain(changes: Readonly<Record<string, number>>) {
  const months = Object.keys(changes).sort()
  if (!months.length) return {}
  let value = 100
  const index: Record<string, number> = { [shiftMonth(months[0]!, -1)]: value }
  for (const m of months) index[m] = value *= 1 + changes[m]! / 100
  return index
}
export const trCpi = cpiLookup(chain(tcmb.tufe))

/** USD/TL'nin ay sonlarından ölçülen yıllık oynaklığı. Sakin dönem kısa bakışta riski gizlediği için bütün seri kullanılır. */
export const usdTryVolatility = (() => {
  const ends = Object.keys(usdTryRates).sort().map(m => usdTryRates[m]!.end)
  const changes = ends.slice(1).map((v, i) => Math.log(v / ends[i]!)), mean = changes.reduce((a, b) => a + b, 0) / changes.length
  return Math.sqrt(changes.reduce((s, c) => s + (c - mean) ** 2, 0) / (changes.length - 1) * 12)
})()
