import { useMemo } from 'react'
import { useData } from '../app/data'
import { nasdaqChange, usdTryVolatility } from '../engine/market'
import { startSimulationPlan } from '../engine/phases'
import { classWeights, liraWeights, measuredRisk, riskModel, startRiskPlan } from '../engine/risk'

/** Simülasyonların oynaklığı: elle yazılan, yoksa risk varsayımları, o da yoksa geçmiş kapanışlar. `expected` nominal dolar getirisidir. */
export function useVolatility() {
  const { results, accounts, plans } = useData()
  return useMemo(() => {
    const own = plans.find(p => p.id === 'simulation') ?? startSimulationPlan(), risk = plans.find(p => p.id === 'risk') ?? startRiskPlan(), last = results.at(-1)
    if (!last) return { own, volatility: own.volatility ?? 0.15, expected: null }
    const weights = classWeights(last, accounts), m = riskModel(risk, weights, { risk: usdTryVolatility, share: liraWeights(last, accounts, weights) })
    const model = m && 'risk' in m ? m : null
    return { own, volatility: own.volatility ?? model?.risk ?? measuredRisk(results, risk.riskFree, nasdaqChange)?.volatility ?? 0.15, expected: model?.expected ?? null }
  }, [results, accounts, plans])
}
