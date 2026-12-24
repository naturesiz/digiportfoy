import { monthlyRate, monthsBetween } from './finance'
import type { CpiLookup } from './cpi'
import { shiftMonth, type MonthResult } from './months'
import type { RetirementPlan } from './plans'

/** Bütün tutarlar bugünün doları, bütün getiriler enflasyon düşülmüş orandır. */

/** Yıl sonlarında çekilen eşit tutarın bugünkü değeri. */
function annuity(yearly: number, rate: number, years: number) {
  if (years <= 0) return 0
  return Math.abs(rate) < 1e-9 ? yearly * years : yearly * (1 - (1 + rate) ** -years) / rate
}

export function futureValue(start: number, monthly: number, annual: number, months: number) {
  const r = monthlyRate(annual)
  if (Math.abs(r) < 1e-12) return start + monthly * months
  const growth = (1 + r) ** months
  return start * growth + monthly * (growth - 1) / r
}
function neededContribution(start: number, target: number, annual: number, months: number) {
  if (months <= 0) return null
  const r = monthlyRate(annual)
  if (Math.abs(r) < 1e-12) return (target - start) / months
  const growth = (1 + r) ** months
  return (target - start * growth) / ((growth - 1) / r)
}

/** Emeklilik başında elde olması gereken tutar. Emekli maaşı bağlandıktan sonra çekimi azaltır. */
function requiredAt(start: string, plan: RetirementPlan, annual: number) {
  const months = Math.max(0, plan.endAge * 12 - monthsBetween(plan.birth, start)), years = months / 12
  const pensionFrom = shiftMonth(plan.birth, plan.pensionAge * 12)
  let value = 0
  for (let y = 0; y * 12 < months; y++) {
    const count = Math.min(12, months - y * 12)
    let drawn = 0
    for (let i = 1; i <= count; i++) drawn += Math.max(0, plan.monthlySpend - (shiftMonth(start, y * 12 + i) >= pensionFrom ? plan.pension : 0))
    value += annuity(drawn * 12 / count, annual, count / 12) / (1 + annual) ** y
  }
  return value + plan.reserve / (1 + annual) ** years
}

export interface RetirementCase {
  annual: number
  /** Emeklilik ayında gereken ve beklenen tutar. */
  required: number; projected: number; ratio: number | null
  /** Hedefe yetmek için gereken aylık katkı; 0 ise bugünkü birikim tek başına yetiyor. */
  contribution: number | null
  /** Bugünden sonra hiç katkı yapılmasa bugünkü portföyün gerekene oranı. */
  coast: number | null
  /** Bugün emekli olunsa gereken tutar. */
  requiredNow: number
}
export interface Retirement {
  month: string; portfolio: number; age: number; retireAge: number; months: number
  contribution: number
  /** Son 12 ayın bugünkü dolarla gideri ve portföyün o gideri kaç yıl karşıladığı. */
  expenses: number | null; runway: number | null
  /** Hedef harcamayı getirisiz kaç yıl karşılar. */
  targetRunway: number
  cases: [RetirementCase, RetirementCase, RetirementCase]
}

export function retirement(results: MonthResult[], plan: RetirementPlan, cpi: CpiLookup): Retirement | null {
  const last = results.at(-1)
  if (!last) return null
  // Son bir iki ayın endeksi daha yayınlanmamış olabilir; o aylar son bilinen endeksle sayılır.
  let base = last.month
  for (let i = 0; i < 6 && !cpi(base); i++) base = shiftMonth(base, -1)
  const now = cpi(base)?.value
  const real = (month: string, value: number) => now ? value * now / (month > base ? now : cpi(month)?.value ?? now) : value
  const window = results.slice(-24)
  const contribution = plan.contribution
    ?? Math.max(0, window.reduce((s, r) => s + real(r.month, r.contribution - r.withdrawal), 0) / window.length)
  const year = results.slice(-12)
  const expenses = year.length === 12 && year.every(r => r.record.expenses !== null) ? year.reduce((s, r) => s + real(r.month, r.record.expenses!), 0) : null
  const months = Math.max(0, monthsBetween(last.month, plan.retireAt)), portfolio = last.close
  const cases = plan.returns.map((annual): RetirementCase => {
    const required = requiredAt(plan.retireAt > last.month ? plan.retireAt : last.month, plan, annual)
    const projected = futureValue(portfolio, contribution, annual, months)
    const needed = neededContribution(portfolio, required, annual, months)
    const today = required / (1 + annual) ** (months / 12)
    return {
      annual, required, projected, ratio: required > 0 ? projected / required : null,
      contribution: needed === null ? null : Math.max(0, needed), coast: today > 0 ? portfolio / today : null,
      requiredNow: requiredAt(last.month, plan, annual),
    }
  }) as Retirement['cases']
  return {
    month: last.month, portfolio, age: monthsBetween(plan.birth, last.month) / 12, retireAge: monthsBetween(plan.birth, plan.retireAt) / 12, months,
    contribution, expenses, runway: expenses ? portfolio / expenses : null, targetRunway: portfolio / (plan.monthlySpend * 12), cases,
  }
}

/** Yıl yıl portföy: emekliliğe kadar katkıyla büyür, sonra harcama düşer. Sıfırda durur. */
export function wealthPath(r: Retirement, plan: RetirementPlan, annual: number) {
  const rate = monthlyRate(annual), pensionFrom = shiftMonth(plan.birth, plan.pensionAge * 12)
  const total = Math.max(0, plan.endAge * 12 - monthsBetween(plan.birth, r.month))
  const points = [{ month: r.month, value: r.portfolio, retired: r.months === 0 }]
  let value = r.portfolio
  for (let i = 1; i <= total; i++) {
    const month = shiftMonth(r.month, i), retired = i > r.months
    value = value * (1 + rate) + (retired ? -Math.max(0, plan.monthlySpend - (month >= pensionFrom ? plan.pension : 0)) : r.contribution)
    if (value <= 0) { points.push({ month, value: 0, retired }); break }
    if (i % 12 === 0 || i === total) points.push({ month, value, retired })
  }
  return points
}
