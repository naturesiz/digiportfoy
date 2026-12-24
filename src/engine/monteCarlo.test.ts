import { expect, test } from 'vitest'
import { housePath, housePlan, loanOptions, rateFxGrid } from './house'
import { histogram, shareAtLeast, simulate, type SimulationInput } from './monteCarlo'
import { contributionAt, startSimulationPlan } from './phases'
import { housePlanSchema, planSchema, retirementPlanSchema, type Plan } from './plans'
import { affordable, lastingYears, retirementCase, returnOrder, type Retirement } from './retirement'

const base: SimulationInput = { start: 1000, months: 120, retireAt: 120, contribution: () => 0, spend: 0, pension: () => 0, reserve: 0, annual: 0.08, volatility: 0.15, paths: 20_000, seed: 42 }

test('oynaklık yoksa her yol aynı ve elle hesapla uyumlu', () => {
  const s = simulate({ ...base, annual: 0, volatility: 0, months: 24, retireAt: 12, contribution: () => 100, spend: 200, pension: i => i > 18 ? 50 : 0, paths: 3 })
  expect(s.at).toEqual([0, 12, 24])
  expect(s.p50).toEqual([1000, 2200, 100])
  expect([s.p5, s.p95]).toEqual([s.p50, s.p50])
  expect(s.principal).toEqual([1000, 2200, 2200])
  expect(s.success).toBe(1)
  // 12 ay boyunca 2200 + 6 × 50 = 2500; ayda 208,3.
  expect(s.spendable[0]).toBeCloseTo(2500 / 12, 6)
  expect(simulate({ ...base, annual: 0, volatility: 0, months: 24, retireAt: 12, spend: 200, paths: 1 }).alive).toEqual([1, 1, 0])
})
test('ortalama getiri ve oynaklık varsayımı tutar; aynı sayı aynı sonucu verir', () => {
  const s = simulate(base), mean = s.retired.reduce((a, v) => a + v, 0) / s.retired.length
  expect(mean / 1000).toBeCloseTo(1.08 ** 10, 1)
  const logs = [...s.retired].map(v => Math.log(v / 1000)), average = logs.reduce((a, v) => a + v, 0) / logs.length
  expect(Math.sqrt(logs.reduce((a, v) => a + (v - average) ** 2, 0) / logs.length) / Math.sqrt(10)).toBeCloseTo(0.15, 2)
  expect(s.p50.at(-1)! / 1000).toBeCloseTo(Math.exp(10 * (Math.log(1.08) - 0.15 ** 2 / 2)), 1)
  expect(simulate(base).p5).toEqual(s.p5)
  expect(s.p5.at(-1)!).toBeLessThan(s.p25.at(-1)!); expect(s.p75.at(-1)!).toBeLessThan(s.p95.at(-1)!)
  expect(histogram(s.retired).reduce((a, b) => a + b.share, 0)).toBeCloseTo(1)
})
test('harcamanın yetme olasılığı doğrudan simülasyonla aynı', () => {
  const input = { ...base, months: 480, retireAt: 120, contribution: () => 10, spend: 14, pension: (i: number) => i > 240 ? 4 : 0, reserve: 200, paths: 2000, target: 2000 }
  const s = simulate(input)
  expect(s.success).toBeGreaterThan(0.2); expect(s.success).toBeLessThan(0.98)
  expect(shareAtLeast(s.spendable, 14)).toBeCloseTo(s.success, 10)
  expect(s.reached[0]).toBe(0); expect(s.reached[10]).toBeGreaterThan(0.5)
  expect(simulate({ ...input, spend: 11 }).success).toBeCloseTo(shareAtLeast(s.spendable, 11), 10)
})

test('katkı evreleri kendi ayından sonra geçerli olur ve yılda bir artar', () => {
  const plan: Plan = { ...startSimulationPlan(), phases: [{ from: '2027-01', name: '', monthly: 100, growth: 0.1 }, { from: '2029-01', name: '', monthly: 50, growth: 0 }] }
  const at = contributionAt([plan], 7)
  expect(['2026-12', '2027-01', '2027-12', '2028-01', '2029-06'].map(at)).toEqual([7, 100, 100, 110.00000000000001, 50])
  expect(planSchema.safeParse({ ...plan, phases: plan.phases.toReversed() }).success).toBe(false)
  expect(contributionAt([], 7)('2030-01')).toBe(7)
})

test('emeklilikte dayanma süresi, harcanabilir tutar ve getiri sırası', () => {
  const plan = retirementPlanSchema.parse({ id: 'retirement', birth: '1980-01', retireAt: '2030-01', endAge: 70, monthlySpend: 100, returns: [0, 0.03, 0.05], pension: 0, pensionAge: 65, reserve: 0, contribution: 0, updatedAt: 1 })
  expect(lastingYears(plan, 12_000, 100, 0)).toBe(10)
  expect(lastingYears(plan, 24_000, 100, 0)).toBeNull()
  expect(affordable(plan, 24_000, 0)).toBeCloseTo(100)
  const start = { month: '2030-01', portfolio: 24_000, contributionAt: () => 0 }
  expect(retirementCase(plan, start, 0).ratio).toBeCloseTo(1)
  const order = returnOrder(plan, { cases: [0, 1, 2].map(() => ({ projected: 24_000 })) } as unknown as Retirement)!
  expect(order.early).toHaveLength(21)
  expect(order.early.at(-1)!).toBeLessThan(order.even.at(-1)!); expect(order.even.at(-1)!).toBeLessThan(order.late.at(-1)!)
})

test('ev: seçilen ayın sonucu yıl yıl çizgiyle aynı; yüksek faiz yükü artırır', () => {
  const plan = housePlanSchema.parse({
    id: 'house', homeValue: 100_000, downPayment: 40_000, loan: 60_000, loanMonths: 60, loanRate: 0.02, rentTl: 20_000, rentGrowth: 0.2, fxGrowth: 0.15, homeGrowth: 0.02,
    portfolioReturn: 0.06, contribution: 1500, buffer: 10_000, shock: 0.2, pressureLimit: 1500, burdenLimit: 0.4, updatedAt: 1,
  })
  const start = { month: '2026-01', portfolio: 30_000, usdTry: 40, salary: 5000, until: '2040-07' }, r = housePlan(plan, start)
  const { index } = r.first!, end = r.outcome(index), path = housePath(plan, start, index)
  expect(r.end).toEqual(end)
  expect(path.at(-1)).toMatchObject({ month: '2040-07' })
  expect(path.at(-1)!.with).toBeCloseTo(end.withHouse, 4); expect(path.at(-1)!.equity).toBeCloseTo(end.equity, 4); expect(path.at(-1)!.without).toBeCloseTo(end.without, 4)
  expect(r.best!.fits).toBe(true); expect(r.safe!.afterDown).toBeGreaterThanOrEqual(15_000)
  const grid = rateFxGrid(plan, start, index), i = grid.rates.indexOf(0.02)
  expect(grid.values[i]![2]).toBeCloseTo(r.first!.pressure)
  expect(grid.values.at(-1)![2]!).toBeGreaterThan(grid.values[0]![2]!); expect(grid.values[i]![0]!).toBeGreaterThan(grid.values[i]![4]!)
  const loans = loanOptions(plan, start, index)
  expect(loans.find(l => l.planned)!.end).toEqual(end)
  expect(loans[0]).toMatchObject({ loan: 0, downPayment: 100_000, payment: 0, affordable: false })
})
