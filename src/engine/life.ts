import { balanceAfter, monthlyRate, monthsBetween } from './finance'
import { houseFlows } from './house'
import { shiftMonth } from './months'
import type { HousePlan, RetirementPlan } from './plans'
import type { Retirement } from './retirement'

/** Tutarlar bugünün dolarıdır. */
export interface LifeMonth {
  month: string; retired: boolean
  /** Ev alınmazsa portföy; alınırsa portföy, evin değeri ve kalan borç. */
  without: number; liquid: number; home: number; debt: number
  /** Kira yerine ödenen taksitin farkı, emeklilikte çekilen ya da eklenen para. */
  rent: number; instalment: number; flow: number
}
/** Kira bu aydan sonra bugünkü parayla sabit sayılır: kısa vadeli artış varsayımı onlarca yıla uzatılamaz. */
const RENT_MONTHS = 120

/**
 * Bugünden planın bitiş yaşına kadar iki yol: ev `bought` ay sonra alınırsa ve hiç alınmazsa.
 * Emeklilikteki harcamanın kirayı içerdiği varsayılır; ev alınınca kira portföyde kalır, taksit çıkar. Para biterse sıfırda kalır.
 */
export function lifePaths(plan: RetirementPlan, r: Retirement, house: HousePlan, usdTry: number, { bought, annual, inflation }: { bought: number; annual: number; inflation: number }): LifeMonth[] {
  const total = Math.max(0, plan.endAge * 12 - monthsBetween(plan.birth, r.month)), growth = monthlyRate(annual), pensionFrom = shiftMonth(plan.birth, plan.pensionAge * 12)
  const { fx, rent, instalment } = houseFlows(house, { month: r.month, portfolio: r.portfolio, usdTry, salary: null, until: null })
  const real = (v: number, i: number) => v / (1 + inflation) ** (i / 12), saved = (i: number) => { const at = Math.min(i, RENT_MONTHS); return real(rent(at), at) }
  const at = (i: number, without: number, liquid: number, flow: number): LifeMonth => {
    const owned = i >= bought
    return { month: shiftMonth(r.month, i), retired: i > r.months, without, liquid, flow, rent: owned ? saved(i) : 0, instalment: real(instalment(bought, i), i),
      home: owned ? real(house.homeValue * (1 + house.homeGrowth) ** ((i - bought) / 12), i) : 0,
      debt: owned ? real(balanceAfter(house.loan * fx(bought), house.loanRate, house.loanMonths, i - bought) / fx(i), i) : 0 }
  }
  const down = (i: number) => i === bought ? real(house.downPayment, i) : 0
  const list = [at(0, r.portfolio, Math.max(0, r.portfolio - down(0)), 0)]
  for (let i = 1; i <= total; i++) {
    const before = list[i - 1]!, month = shiftMonth(r.month, i), flow = i > r.months ? -Math.max(0, plan.monthlySpend - (month >= pensionFrom ? plan.pension : 0)) : r.contributionAt(month)
    list.push(at(i, Math.max(0, before.without * (1 + growth) + flow), Math.max(0, before.liquid * (1 + growth) + flow + before.rent - before.instalment - down(i)), flow))
  }
  return list
}
