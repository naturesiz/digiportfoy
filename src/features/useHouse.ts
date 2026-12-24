import { useMemo } from 'react'
import { useData } from '../app/data'
import { monthsBetween } from '../engine/finance'
import { housePlan, type HouseStart } from '../engine/house'
import { contributionAt } from '../engine/phases'
import { useVolatility } from './useVolatility'

/** Ev planı, bugünkü başlangıcı ve alım zamanı hesabı. Plan, kapanış ya da kur yoksa `start` ve `result` boştur. */
export function useHouse() {
  const { results, plans, usdTry } = useData(), { own } = useVolatility()
  const plan = plans.find(p => p.id === 'house'), retire = plans.find(p => p.id === 'retirement'), last = results.at(-1)
  const start = useMemo((): HouseStart | null => {
    if (!plan || !last || !usdTry) return null
    // Evreler bugünün dolarıyla yazılır; ev hesabı o ayın dolarıyla yürür.
    const phased = plans.some(p => p.id === 'simulation' && p.phases.length > 0), at = contributionAt(plans, plan.contribution)
    return {
      month: last.month, portfolio: last.close, usdTry, salary: results.findLast(r => r.record.salary !== null)?.record.salary ?? null, until: retire?.retireAt ?? null,
      contributionAt: phased ? m => at(m) * (1 + own.inflation) ** (monthsBetween(last.month, m) / 12) : undefined,
    }
  }, [plan, plans, last, usdTry, results, retire, own.inflation])
  const result = useMemo(() => plan && start ? housePlan(plan, start) : null, [plan, start])
  return { plan, retire, start, result }
}
