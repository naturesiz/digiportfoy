import { monthsBetween } from './finance'
import { houseFlows } from './house'
import type { SimulationInput } from './monteCarlo'
import { shiftMonth } from './months'
import type { Pace } from './phases'
import type { HousePlan, RetirementPlan } from './plans'
import { retirementCase, wealthMonths, type Retirement } from './retirement'

/**
 * Emeklilik, ev ve simülasyonun ortak hesabı. Tutarlar bugünün dolarıdır. Ev, ayrı bir plan değil aynı portföyden
 * çıkan paradır: peşinat ve taksit çıkar, ödenmeyen kira kalır. Emeklilikteki her hesap bu yolla da yapılabilir.
 */
export interface LifeSide { plan: RetirementPlan; r: Retirement }
export interface HouseSide extends LifeSide {
  bought: number
  /** Aylara göre evin değeri, kalan borç, taksit ve ödenmeyen kira. */
  at: (i: number) => { home: number; debt: number; instalment: number; rent: number }
}

/** Ev `bought` ay sonra alınırsa aynı plan. */
export function withHouse({ plan, r }: LifeSide, house: HousePlan, usdTry: number, bought: number, inflation: number): HouseSide {
  const f = houseFlows(house, { usdTry, inflation }), real = (v: number, i: number) => v / (1 + inflation) ** (i / 12)
  // Evi olanın harcaması ayrıca yazılmışsa kira onun içinde değildir, bir de geri eklenmez.
  const own = plan.homeSpend ?? null
  const extraAt = (month: string, retired: boolean) => {
    const i = monthsBetween(r.month, month)
    return real(retired && own !== null && i > bought ? -f.instalment(bought, i - 1) : f.extra(bought, i), i)
  }
  const next: Retirement = { ...r, portfolio: r.portfolio + extraAt(r.month, false), extraAt }, spending = own === null ? plan : { ...plan, monthlySpend: own }
  next.cases = r.paces.map(p => retirementCase(spending, next, p)) as Retirement['cases']
  return {
    plan: spending, r: next, bought,
    at: i => i < bought ? { home: 0, debt: 0, instalment: 0, rent: 0 } : { home: real(f.home(i), i), debt: real(f.debt(bought, i), i), instalment: real(f.instalment(bought, i), i), rent: real(f.rent(i), i) },
  }
}

export interface LifeMonth { month: string; retired: boolean; without: number; /** Ev alınınca portföyde kalan. */ liquid: number; home: number; debt: number }
/** Bugünden planın sonuna ay ay iki yol: ev alınmazsa ve alınırsa. Para bir kez biterse sıfırda kalır. */
export function lifePaths(base: LifeSide, side: HouseSide | null, pace: Pace): LifeMonth[] {
  const { plan, r } = base, total = Math.max(0, plan.endAge * 12 - monthsBetween(plan.birth, r.month))
  const without = wealthMonths(r, plan, pace), liquid = side && side.r.portfolio >= 0 ? wealthMonths(side.r, side.plan, pace) : []
  return Array.from({ length: total + 1 }, (_, i) => {
    const at = side?.at(i)
    return { month: shiftMonth(r.month, i), retired: i > r.months, without: i ? without[i - 1]?.value ?? 0 : r.portfolio,
      liquid: !side ? 0 : i ? liquid[i - 1]?.value ?? 0 : Math.max(0, side.r.portfolio), home: at?.home ?? 0, debt: at?.debt ?? 0 }
  })
}

export interface BuyingYear { index: number; month: string; /** Emeklilikte gerekenin karşılanan kısmı. */ ratio: number | null; /** Planın sonunda portföy ve ev. */ end: number; lasts: boolean }
/** Ev alımı ertelendikçe emeklilik nasıl değişir? Bugünden emekliliğe altı ayda bir. */
export function buyingYears(base: LifeSide, house: HousePlan, usdTry: number, inflation: number, which: number): BuyingYear[] {
  return Array.from({ length: Math.floor(base.r.months / 6) + 1 }, (_, k) => {
    const side = withHouse(base, house, usdTry, k * 6, inflation), path = lifePaths(base, side, base.r.paces[which]!), last = path.at(-1)!
    return { index: k * 6, month: shiftMonth(base.r.month, k * 6), ratio: side.r.cases[which]!.ratio, end: last.liquid + last.home - last.debt, lasts: path.every(m => m.liquid > 0) }
  })
}

/** Aynı yolun dalgalanan hâli için girdi. */
export function simulationInput({ plan, r }: LifeSide, pace: Pace, options: Pick<SimulationInput, 'volatility' | 'paths' | 'seed'>): SimulationInput {
  const pensionFrom = shiftMonth(plan.birth, plan.pensionAge * 12), at = (i: number) => shiftMonth(r.month, i)
  return {
    ...options, start: r.portfolio, retireAt: r.months, months: Math.max(r.months, plan.endAge * 12 - monthsBetween(plan.birth, r.month)), annual: pace.work, annualAfter: pace.rest,
    contribution: i => r.contributionAt(at(i)) * pace.saving, extra: r.extraAt && (i => r.extraAt!(at(i), i > r.months)),
    spend: plan.monthlySpend, pension: i => at(i) >= pensionFrom ? plan.pension : 0, reserve: plan.reserve,
  }
}
