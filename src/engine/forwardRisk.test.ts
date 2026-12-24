import { describe, expect, it } from 'vitest'
import { forwardRisk, type ForwardInput } from './forwardRisk'
import { loanOptions } from './house'

const calm: ForwardInput = { coverage: 1.5, runway: 30, drawdown: 0, burden: 0.1, divergence: 0, hasHouse: true, shortMonths: 0, expenseGrowth: 0, volatility: 0.1, percent: v => String(v) }
describe('ileriye dönük risk puanı', () => {
  it('her şey rahatsa sıfır, hepsi kötüyse yüzdür', () => {
    expect(forwardRisk(calm).total).toBe(0)
    expect(forwardRisk({ ...calm, coverage: 0.3, runway: 0, drawdown: -0.5, burden: 1, divergence: 1, shortMonths: 5, expenseGrowth: 1, volatility: 1 }).total).toBeCloseTo(100)
  })
  it('tek parça yalnız kendi ağırlığı kadar etkiler', () => { expect(forwardRisk({ ...calm, runway: 15 }).total).toBeCloseTo(7.5) })
  it('eksik veri düşük risk sayılmaz; ev planının olmaması eksik veri değildir', () => {
    expect(forwardRisk({ ...calm, coverage: null })).toMatchObject({ total: null, missing: ['Emeklilikte paranın yetmemesi'] })
    expect(forwardRisk({ ...calm, hasHouse: false, burden: null, divergence: null }).total).toBe(0)
  })
})

describe('kredi seçenekleri', () => {
  const plan = { id: 'house' as const, homeValue: 100_000, downPayment: 40_000, loan: 60_000, loanMonths: 60, loanRate: 0.01, rentTl: 0, rentGrowth: 0, fxGrowth: 0, homeGrowth: 0, portfolioReturn: 0.1, contribution: 2000, buffer: 20_000, shock: 0.2, pressureLimit: 2000, burdenLimit: 0.4, updatedAt: 1 }
  const list = loanOptions(plan, { month: '2026-01', portfolio: 90_000, usdTry: 10, salary: 4000, until: null }, 0)
  it('sınırı bozan kredi seçilmez', () => {
    for (const l of list) { if (!l.passes) expect(l.best).not.toContain('balanced'); expect(l.risk).toBeGreaterThanOrEqual(0); expect(l.risk).toBeLessThanOrEqual(100) }
    expect(list.filter(l => l.best.includes('balanced'))).toHaveLength(1)
    expect(list.find(l => l.best.includes('largest'))!.loan).toBe(Math.max(...list.filter(l => l.passes).map(l => l.loan)))
  })
  it('peşinat arttıkça portföy azalır, risk yükselir', () => { expect(list[0]!.end.lowest).toBeLessThan(list.at(-1)!.end.lowest) })
})
