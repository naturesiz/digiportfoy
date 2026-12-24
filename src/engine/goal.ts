import { monthlyRate } from './finance'
import type { MonthResult } from './months'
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

/** Yıllık getiri hedefi ve aylık birikimle çizilen plan. Katkılar ay sonunda eklenir. */
export function goalProgress(results: MonthResult[], plan: GoalPlan): GoalProgress | null {
  const last = results.at(-1)
  if (!last || results[0]!.open <= 0) return null
  const growth = 1 + monthlyRate(plan.yearReturn)
  const year = results.filter(r => r.month.slice(0, 4) === last.month.slice(0, 4))
  const open = year[0]!.open, months = Number(last.month.slice(5))
  const path: number[] = []
  let value = results[0]!.open
  for (let i = 0; i < results.length; i++) path.push(value = value * growth + plan.monthlySaving)
  // Portföye en yakın plan ayı bugünden kaç ay uzakta? Hedef hiç artmıyorsa böyle bir ay yoktur.
  let ahead = 0
  if (growth > 1 || plan.monthlySaving > 0) {
    const gap = (v: number) => Math.abs(v - last.close)
    for (let next; ahead < 600 && gap(next = value * growth + plan.monthlySaving) < gap(value); value = next) ahead++
    const past = [results[0]!.open, ...path]
    if (!ahead) while (-ahead < results.length && gap(past.at(ahead - 2)!) < gap(past.at(ahead - 1)!)) ahead--
  }
  let yearEnd = open
  for (let i = 0; i < 12; i++) yearEnd = yearEnd * growth + plan.monthlySaving
  return {
    year: last.month.slice(0, 4), months, target: open * plan.yearReturn, due: open * (growth ** months - 1),
    earned: year.reduce((s, r) => s + r.result, 0), yearEnd, missing: Math.max(0, yearEnd - last.close), path, lead: ahead,
  }
}
