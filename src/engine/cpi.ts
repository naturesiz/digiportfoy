import cpi from '../data/cpi.json'
import { shiftMonth } from './months'

export interface Cpi { value: number; estimated: boolean }
export type CpiLookup = (month: string) => Cpi | null

/**
 * Yayınlanmış ABD enflasyon endeksi. İki yayınlanmış ay arasında kalan boşluk (Ekim 2025 hiç yayınlanmadı)
 * eşit oranlı ilerlemeyle doldurulur ve `estimated` işaretlenir; son yayından sonrası tahmin edilmez.
 */
export function cpiLookup(published: Readonly<Record<string, number>>, fill = true): CpiLookup {
  const known = Object.keys(published).sort()
  return month => {
    const exact = published[month]
    if (exact !== undefined) return { value: exact, estimated: false }
    const after = fill ? known.findIndex(m => m > month) : -1
    if (after < 1) return null
    const from = known[after - 1]!, to = known[after]!
    let step = 0, span = 0
    for (let m = from; m < to; m = shiftMonth(m, 1)) { span++; if (m < month) step++ }
    return { value: published[from]! * (published[to]! / published[from]!) ** (step / span), estimated: true }
  }
}

export const usCpi = cpiLookup(cpi.months)
export const lastCpiMonth = Object.keys(cpi.months).sort().at(-1)!
