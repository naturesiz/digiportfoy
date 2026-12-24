import { monthsBetween } from './finance'
import type { Plan, SimulationPlan } from './plans'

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

export const startSimulationPlan = (): SimulationPlan => ({ id: 'simulation', volatility: null, inflation: 0.025, paths: 5000, seed: 42, phases: [], updatedAt: 0 })
