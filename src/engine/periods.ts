import type { MonthResult } from './months'
import { compound } from './performance'

export interface Period { rate: number | null; result: number; months: number }
export interface YearPeriods { year: string; months: Array<Period | null>; quarters: Array<Period | null>; halves: Array<Period | null>; total: Period }

const period = (list: MonthResult[]): Period | null => list.length ? { rate: compound(list), result: list.reduce((s, r) => s + r.result, 0), months: list.length } : null

/** Yılın ay, çeyrek, yarıyıl ve toplam getirisi. Oranlar toplanmaz, birbirinin üstüne işletilir. */
export function yearPeriods(results: MonthResult[]): YearPeriods[] {
  const years = [...new Set(results.map(r => r.month.slice(0, 4)))]
  return years.map(year => {
    const list = results.filter(r => r.month.startsWith(year)), within = (size: number) => Array.from({ length: 12 / size }, (_, i) =>
      period(list.filter(r => Math.floor((Number(r.month.slice(5)) - 1) / size) === i)))
    return { year, months: within(1), quarters: within(3), halves: within(6), total: period(list)! }
  })
}

export interface Versus { month: string; own: number; others: Array<number | null> }
/** 100'den başlayan endeksler: portföyün katkısız getirisi ve yanındaki ölçüler. Verisi biten seri orada durur. */
export function versusMarket(results: MonthResult[], changes: Array<(month: string) => number | null>): Versus[] {
  let own = 100, others: Array<number | null> = changes.map(() => 100)
  return results.map(r => {
    own *= 1 + (r.rate ?? 0)
    others = others.map((v, i) => { const c = changes[i]!(r.month); return v === null || c === null ? null : v * (1 + c) })
    return { month: r.month, own, others }
  })
}
