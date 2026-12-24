import { describe, expect, it } from 'vitest'
import { lifePaths } from './life'
import type { HousePlan, RetirementPlan } from './plans'
import { monthsUnder, openings } from './history'
import { readiness, readinessAhead, retirement } from './retirement'
import { monthlyTail, monthsTo } from './risk'
import type { MonthResult } from './months'

const plan: RetirementPlan = { id: 'retirement', birth: '1980-01', retireAt: '2030-01', endAge: 60, monthlySpend: 1000, pension: 0, pensionAge: 60, reserve: 0, returns: [0, 0, 0], contribution: 500, updatedAt: 0 }
const house: HousePlan = { id: 'house', homeValue: 50_000, downPayment: 20_000, loan: 0, loanMonths: 12, loanRate: 0.02, rentTl: 3000, rentGrowth: 0, fxGrowth: 0, homeGrowth: 0, portfolioReturn: 0, contribution: 500, buffer: 0, shock: 0, pressureLimit: 0, burdenLimit: 1, updatedAt: 0 }
const rows = (closes: number[]) => closes.map((close, i) => ({ month: `2028-${String(i + 1).padStart(2, '0')}`, close, contribution: 500, withdrawal: 0, rate: 0, record: { expenses: null } }) as unknown as MonthResult)
const r = retirement(rows([90_000, 100_000]), plan, () => null)!

describe('ev alınan ve alınmayan yol', () => {
  const path = lifePaths(plan, r, house, 30, { bought: 6, annual: 0, inflation: 0 })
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
  it('para sıfırın altına inmez', () => { expect(Math.min(...lifePaths(plan, r, { ...house, downPayment: 500_000 }, 30, { bought: 0, annual: 0, inflation: 0 }).map(m => m.liquid))).toBe(0) })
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
