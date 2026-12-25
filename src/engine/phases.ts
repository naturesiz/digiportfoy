import { monthsBetween } from './finance'
import type { Plan, RetirementPlan, SimulationPlan } from './plans'

export type Phase = SimulationPlan['phases'][number]

/**
 * Aya göre katkı. Evre yazılmışsa ilgili evrenin tutarı, yılda bir artarak; ilk evreden önce ve evre yoksa `base`.
 */
export function contributionAt(plans: Plan[], base: number) {
  const phases = plans.find(p => p.id === 'simulation')?.phases ?? []
  return (month: string) => {
    const phase = phases.findLast(p => p.from <= month)
    return phase ? phase.monthly * (1 + phase.growth) ** Math.floor(monthsBetween(phase.from, month) / 12) : base
  }
}

/** Bir durumun yıllık getirileri, enflasyon düşülmüş: emekliliğe kadar ve sonrasında. `saving` katkının çarpanıdır. */
export interface Pace { work: number; rest: number; saving: number }
/** Tek sayı verilirse iki dönemin getirisi de odur. */
export const paceOf = (p: number | Pace): Pace => typeof p === 'number' ? { work: p, rest: p, saving: 1 } : p
export const inflationOf = (plans: Plan[]) => (plans.find(p => p.id === 'simulation') ?? startSimulationPlan()).inflation

/** Temkinli, orta, iyimser: emeklilik, ev ve simülasyon hep bunlarla hesaplar. */
export function pacesOf(plan: RetirementPlan, plans: Plan[]): [Pace, Pace, Pace] {
  // Çalışırken getiri ayrıca yazılmamışsa ortası ev planındakidir; öbür ikisinin ona uzaklığı değişmez.
  const house = plans.find(p => p.id === 'house'), shift = house ? (1 + house.portfolioReturn) / (1 + inflationOf(plans)) - 1 - plan.returns[1] : 0
  const [low, high] = plan.savingFactors ?? [1, 1]
  return ([low, 1, high] as const).map((saving, i) => ({ work: plan.workReturns?.[i] ?? plan.returns[i]! + shift, rest: plan.returns[i]!, saving })) as [Pace, Pace, Pace]
}

export const startSimulationPlan = (): SimulationPlan => ({ id: 'simulation', volatility: null, inflation: 0.025, paths: 5000, seed: 42, phases: [], updatedAt: 0 })
