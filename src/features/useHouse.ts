import { useMemo } from 'react'
import { useData } from '../app/data'
import { usCpi } from '../engine/cpi'
import { monthsBetween } from '../engine/finance'
import { housePlan, type HouseStart } from '../engine/house'
import { shiftMonth } from '../engine/months'
import { contributionAt, inflationOf } from '../engine/phases'
import { retirement, type Retirement } from '../engine/retirement'

/**
 * Ev planı, bugünkü başlangıcı ve alım zamanı hesabı. Emeklilik planı varsa getiri ve katkı oradan gelir; `which` temkinli,
 * orta ya da iyimser durumdur. Plan, kapanış ya da kur yoksa `start` ve `result` boştur.
 */
export function useHouse(which = 1, given?: Retirement | null) {
  const { results, plans, usdTry } = useData(), inflation = inflationOf(plans)
  const plan = plans.find(p => p.id === 'house'), retire = plans.find(p => p.id === 'retirement'), last = results.at(-1)
  const own = useMemo(() => given || !retire ? null : retirement(results, retire, usCpi, plans), [given, retire, results, plans]), r = given ?? own
  const start = useMemo((): HouseStart | null => {
    if (!plan || !last || !usdTry) return null
    const phases = plans.find(p => p.id === 'simulation')?.phases ?? [], pace = r?.paces[which], flat = contributionAt(plans, plan.contribution)
    // Katkı bugünün dolarıyla yazılır; ev hesabı o ayın dolarıyla yürür.
    const at = r && pace ? (m: string) => r.contributionAt(m) * pace.saving : phases.length ? flat : null
    return {
      month: last.month, portfolio: last.close, usdTry, inflation, salary: results.findLast(x => x.record.salary !== null)?.record.salary ?? null, until: retire?.retireAt ?? null,
      annual: pace && (1 + pace.work) * (1 + inflation) - 1, late: phases.length > 1 ? shiftMonth(phases.at(-1)!.from, -1) : undefined,
      contributionAt: at ? m => at(m) * (1 + inflation) ** (monthsBetween(last.month, m) / 12) : undefined,
    }
  }, [plan, plans, last, usdTry, results, retire, r, which, inflation])
  const result = useMemo(() => plan && start ? housePlan(plan, start) : null, [plan, start])
  return { plan, retire, start, result }
}
