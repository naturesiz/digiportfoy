import { useDeferredValue, useMemo } from 'react'
import { create } from 'zustand'
import { useData, useShow } from '../app/data'
import { usCpi } from '../engine/cpi'
import { monthsBetween } from '../engine/finance'
import type { StrategyId } from '../engine/house'
import { lifePaths, simulationInput, withHouse, type LifeSide } from '../engine/life'
import { simulate, type Simulation, type SimulationInput } from '../engine/monteCarlo'
import { shiftMonth } from '../engine/months'
import { inflationOf, type Pace } from '../engine/phases'
import { retirement, retirementCase, type Retirement } from '../engine/retirement'
import { useHouse } from './useHouse'
import { useVolatility } from './useVolatility'

export type When = 'none' | StrategyId | 'own'
export const PACES = ['Temkinli', 'Orta', 'İyimser']
/** Emeklilik, Ev ve Simülasyon sayfalarının ortak seçimi: birinde değişen öbürlerinde de değişir. `when` boşsa ilk uygun ay. */
export const useLifeChoice = create<{ which: number; when: When | null; month: string; nominal: boolean }>(() => ({ which: 1, when: null, month: '', nominal: false }))

export interface Trial { annual: number | null; volatility: number | null; contribution: number | null }
const START = { which: 1, when: null, month: '', nominal: false } as const

/** Üç sayfanın ortak hesabı. `fixed` ise sayfalardaki seçime değil orta duruma ve ilk uygun aya bakar. */
export function useLife({ trial, fixed }: { trial?: Trial; fixed?: boolean } = {}) {
  const { results, plans, usdTry } = useData(), chosen = useLifeChoice(), { which, when, month, nominal } = fixed ? START : chosen
  const plan = plans.find(p => p.id === 'retirement'), inflation = inflationOf(plans)
  const base = useMemo((): LifeSide | null => {
    const r = plan && retirement(results, plan, usCpi, plans)
    if (!plan || !r) return null
    const { annual = null, contribution = null } = trial ?? {}
    if (annual === null && contribution === null) return { plan, r }
    const paces = r.paces.map((p): Pace => annual === null ? p : { ...p, work: annual, rest: annual }) as Retirement['paces']
    const next: Retirement = { ...r, paces, ...contribution === null ? {} : { contribution, contributionAt: () => contribution } }
    return { plan, r: { ...next, cases: paces.map(p => retirementCase(plan, next, p)) as Retirement['cases'] } }
  }, [results, plan, plans, trial])
  const { plan: house, start, result } = useHouse(which, base?.r)
  return useMemo(() => {
    if (!base) return null
    const options = result && { today: result.today, first: result.first, best: result.best, safe: result.safe, own: result.months[month && start ? Math.max(0, Math.min(result.months.length - 1, monthsBetween(start.month, month))) : result.nearest.index]! }
    // Seçilen durumun koşulları artık tutmuyorsa ev alınmamış sayılır.
    const picked: When = !options ? 'none' : when === 'none' || options[when ?? 'first'] === null ? 'none' : when ?? 'first'
    const option = options && picked !== 'none' ? options[picked]! : null
    const side = option && house && usdTry ? withHouse(base, house, usdTry, option.index, inflation) : null
    const pace = base.r.paces[which]!, path = lifePaths(base, side, pace)
    return { base, side, now: side ?? base, house: house ?? null, start, result, options, option, picked, which, nominal, pace, path, inflation, usdTry }
  }, [base, house, start, result, when, month, which, nominal, inflation, usdTry])
}
export type Life = NonNullable<ReturnType<typeof useLife>>

const done = new Map<string, Simulation>()
/** Aynı girdiyle hesap bir kez yapılır; sayfalar arasında gezerken beklenmez. */
function remembered(input: SimulationInput) {
  let key = [input.start, input.retireAt, input.annual, input.annualAfter, input.volatility, input.paths, input.seed, input.spend, input.reserve].join()
  for (let i = 1; i <= input.months; i++) key += ';' + (i <= input.retireAt ? input.contribution(i) : input.pension(i)) + ',' + (input.extra?.(i) ?? 0)
  const known = done.get(key)
  if (known) return known
  const result = simulate(input)
  done.set(key, result)
  if (done.size > 8) done.delete(done.keys().next().value!)
  return result
}

/** Aynı iki yolun dalgalanan hâli. Hesap birkaç yüz milisaniye sürebilir; sayfa beklemesin diye sonuç arkadan gelir. */
export function useLifeSimulation(life: Life | null, volatility?: number | null) {
  const { own, volatility: usual } = useVolatility(), used = volatility ?? usual
  const inputs = useMemo(() => {
    if (!life) return null
    const options = { volatility: used, paths: own.paths, seed: own.seed }
    return { life, without: simulationInput(life.base, life.pace, options), now: life.side && simulationInput(life.side, life.pace, options) }
  }, [life, used, own.paths, own.seed])
  const late = useDeferredValue(inputs, null)
  const result = useMemo(() => {
    if (!late) return null
    const without = remembered(late.without)
    return { life: late.life, without, now: late.now ? remembered(late.now) : without }
  }, [late])
  return { result, volatility: used, own }
}
export type LifeSimulation = NonNullable<ReturnType<typeof useLifeSimulation>['result']>

/** Ortak hesabın tutarlarını yazar: `at` ay sonraki tutar, seçime göre bugünkü ya da o günün parasıyla. */
export function useLifeMoney(life: Pick<Life, 'nominal' | 'inflation'> | null) {
  const { show, signed, convert } = useShow(), nominal = life?.nominal ?? false, inflation = life?.inflation ?? 0
  const factor = (i: number) => nominal ? (1 + inflation) ** (i / 12) : 1
  return {
    factor, money: (v: number, i = 0) => show(v * factor(i)), signedMoney: (v: number, i = 0) => signed(v * factor(i)), number: (v: number, i = 0) => convert(v * factor(i)) ?? 0,
  }
}
export const lifeMonth = (life: Life, i: number) => shiftMonth(life.base.r.month, i)
