import { monthlyRate } from './finance'
import { shiftMonth, type MonthResult } from './months'
import type { GoalPlan } from './plans'

export interface GoalProgress {
  year: string; months: number
  /** Yılın açılışına göre istenen getiri, bugüne düşen payı ve gerçekleşen; dolar. */
  target: number; due: number; earned: number
  /** Yıl sonunda ulaşılmak istenen portföy ve bugün eksik kalan. */
  yearEnd: number; missing: number
  /** İlk kapanıştan beri, plana göre her ayın sonunda olması gereken tutar. */
  path: number[]
  /** Portföy planın kaç ay önünde (artı) ya da gerisinde (eksi). */
  lead: number
}

/** Yılın getiri hedefi; o yıla ayrıca yazılmamışsa genel hedef. */
export const goalRate = (plan: GoalPlan, year: string) => plan.yearRates?.[year] ?? plan.yearReturn

/** Yıllık getiri hedefi ve aylık birikimle çizilen plan. Katkılar ay sonunda eklenir. */
export function goalProgress(results: MonthResult[], plan: GoalPlan): GoalProgress | null {
  const last = results.at(-1)
  if (!last || results[0]!.open <= 0) return null
  const step = (v: number, month: string) => v * (1 + monthlyRate(goalRate(plan, month.slice(0, 4)))) + plan.monthlySaving
  const year = results.filter(r => r.month.slice(0, 4) === last.month.slice(0, 4))
  const open = year[0]!.open, months = Number(last.month.slice(5))
  const path: number[] = []
  let value = results[0]!.open
  for (const r of results) path.push(value = step(value, r.month))
  // Portföye en yakın plan ayı bugünden kaç ay uzakta? Hedef hiç artmıyorsa böyle bir ay yoktur.
  let ahead = 0
  if (plan.yearReturn > 0 || plan.monthlySaving > 0) {
    const gap = (v: number) => Math.abs(v - last.close)
    for (let next; ahead < 600 && gap(next = step(value, shiftMonth(last.month, ahead + 1))) < gap(value); value = next) ahead++
    const past = [results[0]!.open, ...path]
    if (!ahead) while (-ahead < results.length && gap(past.at(ahead - 2)!) < gap(past.at(ahead - 1)!)) ahead--
  }
  const rate = goalRate(plan, last.month.slice(0, 4))
  let yearEnd = open
  for (let i = 0; i < 12; i++) yearEnd = step(yearEnd, last.month)
  return {
    year: last.month.slice(0, 4), months, target: open * rate, due: open * ((1 + rate) ** (months / 12) - 1),
    earned: year.reduce((s, r) => s + r.result, 0), yearEnd, missing: Math.max(0, yearEnd - last.close), path, lead: ahead,
  }
}

export interface GoalYear { year: string; months: number; rate: number; open: number; gain: number; saved: number; close: number }
/** Bugünkü portföyden başlayarak yıl yıl plan. İlk satır bu yılın kalan aylarıdır. `until` son çalışma ayıdır: maaş ve birikim onunla biter, tablo da. */
export function goalYears(last: Pick<MonthResult, 'month' | 'close'>, plan: GoalPlan, until: string | null = null, count = 20): GoalYear[] {
  const list: GoalYear[] = []
  let value = last.close, month = shiftMonth(last.month, 1)
  const stop = until && until >= month ? until : null
  while (stop ? month <= stop : list.length < count) {
    const year = month.slice(0, 4), months = (stop?.startsWith(year) ? Number(stop.slice(5)) : 12) + 1 - Number(month.slice(5)), rate = goalRate(plan, year), open = value
    for (let i = 0; i < months; i++) value = value * (1 + monthlyRate(rate)) + plan.monthlySaving
    const saved = plan.monthlySaving * months
    list.push({ year, months, rate, open, saved, gain: value - open - saved, close: value })
    month = shiftMonth(month, months)
  }
  return list
}
