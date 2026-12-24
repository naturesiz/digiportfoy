import type { CpiLookup } from './cpi'
import { shiftMonth, type MonthResult } from './months'

const YEAR = 365 * 86_400_000

export interface Flow { date: Date; month: string; value: number }
export interface Performance {
  from: string; to: string; months: number
  /** Katkılardan arındırılmış toplam getiri. */
  total: number | null
  /** Aynı getirinin yıllık ortalaması; 12 aydan kısa dönemde null. */
  annual: number | null
  /** Paranın yıllık getirisi: katkıların zamanını da sayar. 12 aydan kısa dönemde null. */
  xirr: number | null
  real: RealPerformance | null
}
export interface RealPerformance {
  /** Enflasyonu yayınlanmış son ay; dönemin sonundan önce olabilir. */
  to: string; months: number
  inflation: number
  total: number | null; annual: number | null; xirr: number | null
  /** Endeksi yayınlanmamış, ara değerle doldurulmuş aylar. */
  estimated: string[]
}

const monthEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m, 0))
}

/** Yatırımcının cebinden bakış: açılış ve katkı eksi, çekim ve son değer artı. Katkılar ay sonunda sayılır. */
export function cashFlows(results: MonthResult[]): Flow[] {
  const first = results[0], last = results.at(-1)
  if (!first || !last) return []
  const before = shiftMonth(first.month, -1)
  return [
    { date: monthEnd(before), month: before, value: -first.open },
    ...results.map(r => ({ date: monthEnd(r.month), month: r.month, value: r.withdrawal - r.contribution + (r === last ? r.close : 0) })),
  ]
}

/** Tarihli akışların yıllık getirisi. Çözüm yoksa ya da birden çoksa null; ara çekimler tek başına engel değildir. */
export function xirr(flows: Flow[]): number | null {
  if (!flows.length) return null
  const origin = flows[0]!.date.getTime()
  // x = ln(1 + oran): çok küçük ve çok büyük oranlar aynı sıklıkta taranır.
  const npv = (x: number) => flows.reduce((sum, f) => sum + f.value * Math.exp(-x * (f.date.getTime() - origin) / YEAR), 0)
  const step = 0.025
  let root: number | null = null, before = npv(-9)
  for (let x = -9; x < 9; x += step) {
    const after = npv(x + step)
    if (before === 0 && after === 0) return null
    if (before * after < 0 || after === 0) {
      if (root !== null) return null
      root = x
    }
    before = after
  }
  if (root === null) return null
  let low = root, high = root + step
  const start = Math.sign(npv(low))
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2
    if (Math.sign(npv(middle)) === start) low = middle; else high = middle
  }
  return Math.expm1((low + high) / 2)
}

/** Aradaki ay eksikse ya da bir ayın oranı bilinmiyorsa bileşik getiri hesaplanmaz. */
export function compound(results: MonthResult[]) {
  let index = 1
  for (const [i, r] of results.entries()) {
    if (r.rate === null || i > 0 && shiftMonth(results[i - 1]!.month, 1) !== r.month) return null
    index *= 1 + r.rate
  }
  return results.length ? index - 1 : null
}
const annualise = (total: number | null, months: number) => total === null || total < -1 || months < 12 ? null : (1 + total) ** (12 / months) - 1

function realPerformance(results: MonthResult[], cpi: CpiLookup): RealPerformance | null {
  const base = cpi(shiftMonth(results[0]!.month, -1))
  if (!base) return null
  const missing = results.findIndex(r => !cpi(r.month))
  const covered = missing < 0 ? results : results.slice(0, missing)
  const last = covered.at(-1), end = last && cpi(last.month)
  if (!last || !end) return null
  const growth = end.value / base.value
  const total = compound(covered)
  const real = total === null ? null : (1 + total) / growth - 1
  return {
    to: last.month, months: covered.length, inflation: growth - 1, total: real, annual: annualise(real, covered.length),
    xirr: total === null || covered.length < 12 ? null : xirr(cashFlows(covered).map(f => ({ ...f, value: f.value * base.value / cpi(f.month)!.value }))),
    estimated: covered.map(r => r.month).filter(m => cpi(m)!.estimated),
  }
}

export function performance(results: MonthResult[], cpi: CpiLookup): Performance | null {
  const first = results[0], last = results.at(-1)
  if (!first || !last) return null
  const total = compound(results)
  return {
    from: first.month, to: last.month, months: results.length, total, annual: annualise(total, results.length),
    xirr: total === null || results.length < 12 ? null : xirr(cashFlows(results)), real: realPerformance(results, cpi),
  }
}

/** Son 12 takvim ayı; kayıt o kadar geriye gitmiyorsa null. */
export function lastTwelve(results: MonthResult[]) {
  const last = results.at(-1)
  const from = last && shiftMonth(last.month, -11)
  return from && results.some(r => r.month === from) ? results.filter(r => r.month >= from) : null
}

/** Her ay için, o aya kadarki 12 ayın toplam getirisi. Eksik aylı pencereler atlanır. */
export function rollingYear(results: MonthResult[]) {
  return results.flatMap((r, i) => {
    const total = i < 11 ? null : compound(results.slice(i - 11, i + 1))
    return total === null ? [] : [{ month: r.month, total }]
  })
}
