import { describe, expect, it } from 'vitest'
import { monthsBetween } from './finance'
import { housePlan } from './house'
import { buyingYears, lifePaths, simulationInput, withHouse } from './life'
import { simulate } from './monteCarlo'
import { pacesOf, startSimulationPlan } from './phases'
import type { HousePlan, RetirementPlan } from './plans'
import { monthsUnder, openings } from './history'
import { readiness, readinessAhead, retirement, wealthMonths } from './retirement'
import { monthlyTail, monthsTo } from './risk'
import type { MonthResult } from './months'

const plan: RetirementPlan = { id: 'retirement', birth: '1980-01', retireAt: '2030-01', endAge: 60, monthlySpend: 1000, pension: 0, pensionAge: 60, reserve: 0, returns: [0, 0, 0], contribution: 500, updatedAt: 0 }
const house: HousePlan = { id: 'house', homeValue: 50_000, downPayment: 20_000, loan: 0, loanMonths: 12, loanRate: 0.02, rentTl: 3000, rentGrowth: 0, fxGrowth: 0, homeGrowth: 0, portfolioReturn: 0, contribution: 500, buffer: 0, shock: 0, pressureLimit: 0, burdenLimit: 1, updatedAt: 0 }
const rows = (closes: number[]) => closes.map((close, i) => ({ month: `2028-${String(i + 1).padStart(2, '0')}`, close, contribution: 500, withdrawal: 0, rate: 0, record: { expenses: null } }) as unknown as MonthResult)
const r = retirement(rows([90_000, 100_000]), plan, () => null)!

const flat = { work: 0, rest: 0, saving: 1 }
describe('ev alınan ve alınmayan yol', () => {
  const base = { plan, r }, side = withHouse(base, house, 30, 6, 0), path = lifePaths(base, side, flat)
  it('almayınca emekliliğe kadar katkı eklenir, sonra harcama düşer', () => {
    expect(path[r.months]!.without).toBeCloseTo(100_000 + r.months * 500)
    expect(path[r.months + 10]!.without).toBeCloseTo(100_000 + r.months * 500 - 10_000)
  })
  it('alınca peşinat çıkar, kira cepte kalır', () => {
    expect(path[5]!.liquid).toBe(path[5]!.without)
    expect(path[6]!.without - path[6]!.liquid).toBeCloseTo(20_000)
    // Ayda 100 dolar kira ödenmez.
    expect(path[16]!.without - path[16]!.liquid).toBeCloseTo(19_000)
    expect(path[16]!.home - path[16]!.debt).toBeCloseTo(50_000)
  })
  it('evi olanın harcaması yazılmışsa emeklilikte o düşer, kira geri eklenmez', () => {
    const own = withHouse({ plan: { ...plan, homeSpend: 1500 }, r }, house, 30, 6, 0), list = lifePaths(base, own, flat)
    expect(list[r.months]!.liquid - list[r.months + 10]!.liquid).toBeCloseTo(15_000)
  })
  it('peşinat yetmezse yol orada biter, sonraki katkıyla dirilmez', () => {
    for (const bought of [0, 6]) expect(lifePaths(base, withHouse(base, { ...house, downPayment: 500_000 }, 30, bought, 0), flat).slice(bought).every(m => m.liquid === 0)).toBe(true)
  })
})

describe('üç sayfa aynı hesabı kullanır', () => {
  const life: RetirementPlan = { ...plan, endAge: 70, pension: 200, returns: [0.01, 0.02, 0.03], workReturns: [0.02, 0.05, 0.08], savingFactors: [0.5, 2], reserve: 5000 }
  const home: HousePlan = { ...house, loan: 30_000, loanMonths: 36, rentGrowth: 0.2, fxGrowth: 0.15, homeGrowth: 0.03 }, inflation = 0.03
  const own = retirement(rows([90_000, 100_000]), life, () => null)!, base = { plan: life, r: own }, pace = own.paces[1], side = withHouse(base, home, 30, 9, inflation), path = lifePaths(base, side, pace)
  it('ev hesabının o ayın parasıyla sonucu, ortak yolun enflasyonlu hâlidir', () => {
    const result = housePlan(home, { month: own.month, portfolio: own.portfolio, usdTry: 30, salary: null, until: life.retireAt, inflation, annual: (1 + pace.work) * (1 + inflation) - 1,
      contributionAt: m => own.contributionAt(m) * (1 + inflation) ** (monthsBetween(own.month, m) / 12) }), end = result.outcome(9), at = path[own.months]!, grown = (1 + inflation) ** (own.months / 12)
    expect(end.withHouse).toBeCloseTo(at.liquid * grown, 4); expect(end.without).toBeCloseTo(at.without * grown, 4); expect(end.equity).toBeCloseTo((at.home - at.debt) * grown, 4)
  })
  it('emeklilikte birikecek tutar yolun emeklilik ayıdır; tam karşılanan plan sonunda kalması gerekeni bırakır', () => {
    for (const s of [base, side]) {
      const value = s === base ? path[own.months]!.without : path[own.months]!.liquid
      expect(s.r.cases[1].projected).toBeCloseTo(value, 4)
      const exact = { ...s.r, months: 0, month: life.retireAt, portfolio: s.r.cases[1].required }
      expect(wealthMonths(exact, s.plan, pace).at(-1)!.value).toBeCloseTo(life.reserve, 4)
    }
  })
  it('bugünkü para ve katkısız büyüme ev almadan ölçülür, katkıyla olan evle', () => {
    const alone = readinessAhead(life, own), list = readinessAhead(side.plan, side.r, base)
    list.forEach((m, i) => { expect(m.now).toBeCloseTo(alone[i]!.now!, 6); expect(m.coast).toBeCloseTo(alone[i]!.coast!, 6) })
    expect(list[0]!.funding).toBeCloseTo(side.r.cases[1].ratio!, 6)
    const past = readiness(rows([90_000, 100_000]), side.plan, () => null, [], side.r.extraAt, life).months.at(-1)!
    expect(past.now).toBeCloseTo(list[0]!.now!, 6); expect(past.coast).toBeCloseTo(list[0]!.coast!, 6)
  })
  it('dalgalanma olmayınca simülasyon aynı yoldur', () => {
    for (const s of [base, side]) {
      const sim = simulate(simulationInput(s, pace, { volatility: 0, paths: 2, seed: 1 }))
      sim.at.forEach((i, k) => expect(sim.p50[k]!).toBeCloseTo(s === base ? path[i]!.without : path[i]!.liquid, 3))
    }
  })
  it('katkı emeklilik ayında biter, durumun çarpanıyla değişir', () => {
    const months = wealthMonths(own, life, { work: 0, rest: 0, saving: 2 })
    expect(months[own.months - 1]!.flow).toBe(1000)
    expect(months[own.months]!.flow).toBeLessThan(0)
    expect(own.paces.map(p => p.saving)).toEqual([0.5, 1, 2])
  })
  it('çalışırken getiri yazılmamışsa ev planındaki kullanılır, yoksa emeklilikteki', () => {
    const { workReturns: _, ...bare } = life
    expect(pacesOf(bare, []).map(p => p.work)).toEqual([0.01, 0.02, 0.03])
    const [low, mid] = pacesOf(bare, [{ ...home, portfolioReturn: 0.08 }, { ...startSimulationPlan(), inflation: 0.02 }])
    expect(mid.work).toBeCloseTo(1.08 / 1.02 - 1); expect(mid.work - low.work).toBeCloseTo(0.01)
  })
  it('ev ertelendikçe emekliliğin karşılaması ay ay hesapla aynıdır', () => {
    const list = buyingYears(base, home, 30, inflation, 1)
    expect(list[1]!.ratio).toBeCloseTo(withHouse(base, home, 30, 6, inflation).r.cases[1].ratio!)
    expect(list.at(-1)!.index).toBeLessThanOrEqual(own.months)
  })
})

describe('hedefe yakınlık', () => {
  it('son ayın değişimi parçalarının toplamıdır', () => {
    const { months, change } = readiness(rows([80_000, 90_000, 100_000]), plan, () => null)
    expect(change!.portfolio + change!.time + change!.contribution).toBeCloseTo(change!.total)
    expect(change!.total).toBeCloseTo(months[2]!.funding! - months[1]!.funding!)
    expect(change!.portfolio).toBeGreaterThan(0)
  })
  it('ileride katkılı oran değişmez, hiç eklenmeyen oran ona yaklaşır', () => {
    const list = readinessAhead(plan, r)
    expect(list.at(-1)!.funding).toBeCloseTo(list[0]!.funding!)
    expect(list.at(-1)!.coast).toBeCloseTo(list.at(-1)!.funding!)
  })
})

describe('kuyruk ve toparlanma', () => {
  it('yirmi aydan kısa geçmişte hesaplanmaz', () => { expect(monthlyTail(rows([1, 2]))).toBeNull() })
  it('en kötü yüzde beşi ve ortalamasını verir', () => {
    const list = Array.from({ length: 21 }, (_, i) => ({ rate: (i - 1) / 100 }) as MonthResult), t = monthlyTail(list)!
    expect(t.limit).toBeCloseTo(0); expect(t.average).toBeCloseTo(-0.005); expect(t.worst).toBeCloseTo(-0.01)
  })
  it('hedefe kaç ay kaldığını sayar', () => { expect(monthsTo(1000, 1500, 0, 100)).toBe(5); expect(monthsTo(2000, 1500, 0, 0)).toBe(0); expect(monthsTo(1000, 1500, 0, 0)).toBeNull() })
})

describe('zirve altı ve olumlu işaretler', () => {
  it('zirveye dönünce sayaç sıfırlanır', () => { expect(monthsUnder([0, -0.1, -0.05, 0, -0.02].map(drawdown => ({ month: 'x', drawdown }) as unknown as MonthResult)).map(m => m.months)).toEqual([0, 1, 2, 0, 1]) })
  it('üç aylık gider ve faiz eşiği', () => {
    const last = { month: '2028-01', open: 100, close: 90, contribution: 0, withdrawal: 0, result: -10, drawdown: -0.1, record: { salary: 10, expenses: 10 } } as unknown as MonthResult
    const list = openings({ results: [last], score: [], liquid: 30, loanRate: 0.02, money: String, percent: String })
    expect(list.map(o => o.state)).toEqual(['ok', 'warn', 'ok', 'unknown', 'ok'])
    expect(openings({ results: [last], score: [], liquid: 29, loanRate: null, money: String, percent: String }).map(o => o.state)).toEqual(['warn', 'warn', 'ok', 'unknown', 'unknown'])
  })
})
