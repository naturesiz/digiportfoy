import { describe, expect, it } from 'vitest'
import { cashMonths, resilience, savingChange, savingYears, type CashMonth } from './cashflow'
import { contributionBase, drawdowns, growth, lossFrequency, rollingSharpe, rollingVolatility, rollingXirr, warnings, wealthSteps } from './history'
import { computeMonths, currencySplit, propertyIds, shiftMonth } from './months'
import { setMasked, compact, percent, signedUsd, usd, points, share } from './numbers'
import { startRiskPlan, tryWeights } from './risk'
import type { Account, Month } from './types'

const accounts = [['a', 'Fon'], ['b', 'Nakit'], ['ev', 'Mülk']].map(([id, assetClass]) => ({ id, name: id, assetClass, tlShare: 0, updatedAt: 0 })) as Account[]
const excluded = propertyIds(accounts)
/** Her ay iki hesaba da aynı getiri işler; katkı ilk hesaba girer. */
function months(rates: number[], { contribution = 0, salary = 0, expenses = 0 } = {}) {
  let a = 600, b = 400
  const list: Month[] = rates.map((rate, i) => {
    const open = i ? [null, null, null] : [600, 400, 5000]
    a = (a + contribution) * (1 + rate); b *= 1 + rate
    const row = (accountId: string, k: number, close: number, own = 0) => ({ accountId, open: open[k]!, contribution: own, withdrawal: 0, transfer: 0, close })
    return { month: shiftMonth('2024-01', i), usdTry: 30, prices: [], salary, expenses, statedReturn: null, note: '', updatedAt: 0, rows: [row('a', 0, a, contribution), row('b', 1, b), row('ev', 2, 5000 + i)] } as Month
  })
  return computeMonths(list, excluded)
}

describe('geçmiş', () => {
  it('basamaklar açılıştan kapanışa eksiksiz gider, mülk sayılmaz', () => {
    const list = months([0.1, -0.05, 0.02], { contribution: 100 }), steps = wealthSteps(list, accounts, excluded)
    expect(steps.map(s => s.label)).toEqual(['Başlangıç', 'Eklenen para', 'Fon', 'Nakit', 'Bitiş'])
    expect(steps.slice(0, -1).reduce((s, x) => s + x.value, 0)).toBeCloseTo(list.at(-1)!.close, 6)
    expect(contributionBase(list)).toEqual([1100, 1200, 1300])
  })
  it('düşüş zirveden toparlanmaya kadar tek dönemdir; süren düşüş açık kalır', () => {
    const list = drawdowns(months([0.1, -0.1, -0.1, 0.3, 0.05, -0.02]))
    expect(list).toHaveLength(2)
    expect(list[0]).toMatchObject({ peak: '2024-01', bottom: '2024-03', recovered: '2024-04', months: 2 })
    expect(list[0]!.depth).toBeCloseTo(-0.19, 9)
    expect(list[1]).toMatchObject({ peak: '2024-05', recovered: null, months: 1 })
    expect(drawdowns(months([-0.1]))[0]!.peak).toBeNull()
  })
  it('kayıp sıklığı, ortalama ve hata payı', () => {
    const f = lossFrequency(months([0.02, -0.01, -0.03, 0.04, 0.01, 0.03]))!
    expect(f).toMatchObject({ months: 6, losses: 2, streak: 2 })
    expect(f.averageLoss).toBeCloseTo(-0.02, 9)
    expect(f.mean).toBeCloseTo(0.01, 9)
    // t(5; 0,975) = 2,571; örneklem sapması 0,02608.
    expect(f.margin).toBeCloseTo(2.571 * 0.026077 / Math.sqrt(6), 3)
    expect(lossFrequency(months([0.02]))!.margin).toBeNull()
  })
  it('oynaklık, Sharpe ve XIRR pencere dolunca başlar, eksik ayda atlanır', () => {
    const list = months(Array.from({ length: 14 }, (_, i) => i % 2 ? 0.03 : -0.01))
    expect(rollingVolatility(list, 6)).toHaveLength(9)
    expect(rollingVolatility(list, 6)[0]!.value).toBeCloseTo(0.02 * Math.sqrt(6 / 5) * Math.sqrt(12), 9)
    expect(rollingSharpe(list, 0)[0]!.value).toBeCloseTo(0.01 / (0.02 * Math.sqrt(12 / 11)) * Math.sqrt(12), 9)
    expect(rollingXirr(list).size).toBe(3)
    expect(rollingXirr(list).get('2024-12')).toBeCloseTo((1.03 * 0.99) ** 6 - 1, 2)
    expect(rollingVolatility(list.filter(r => r.month !== '2024-07'), 6).map(v => v.month)).toEqual(['2024-06', '2025-01', '2025-02'])
  })
  it('uyarılar yalnız gerçekten olan işarette yanar; veri azsa susar', () => {
    const run = (rates: number[], rate: (m: string) => number | null = () => 30) => new Map(warnings({ results: months(rates, { salary: 100, expenses: 50 }), cash: cashMonths(months(rates, { salary: 100, expenses: 50 })), score: [6, 6, 6], rate, percent: String, name: String }).map(w => [w.label, w.state]))
    const bad = run([0.01, 0.01, -0.06, -0.06], m => m === '2024-04' ? 40 : 30)
    expect([...bad.values()]).toEqual(['warn', 'ok', 'warn', 'ok', 'unknown', 'warn', 'warn'])
    expect([...run([0.01]).values()]).toEqual(['unknown', 'unknown', 'unknown', 'ok', 'unknown', 'ok', 'ok'])
  })
})

describe('nakit akışı', () => {
  const cash = (salary: number, expenses: number, invest: number, i = 0) => ({ month: shiftMonth('2024-01', i), salary, expenses, invest, saving: salary - expenses, cash: salary - expenses + invest }) as CashMonth
  it('büyümenin kaynakları: maaş, dışarıdan ve yatırım kapanışı verir', () => {
    const list = months([0.1, -0.1, 0.05], { contribution: 50, salary: 100, expenses: 70 }), byMonth = growth(list, 'month'), [year] = growth(list, 'year')
    expect(byMonth.map(g => [g.saving, g.outside])).toEqual([[30, 20], [30, 20], [30, 20]])
    for (const g of [...byMonth, year!]) expect(g.open + g.saving + g.outside + g.result + g.gap).toBeCloseTo(g.close, 9)
    expect(year).toMatchObject({ months: 3, saving: 90, outside: 60 }); expect(year!.gap).toBeCloseTo(0, 9)
  })
  it('12 aylık tasarruf oranı ve değişimin iki parçası', () => {
    const list = Array.from({ length: 24 }, (_, i) => i < 12 ? cash(100, 60, 0, i) : cash(120, 66, 0, i)), years = savingYears(list, m => m < '2025' ? 100 : 110)
    expect(years).toHaveLength(13)
    expect(years.at(-1)!.rate).toBeCloseTo(0.45, 9)
    expect(years[0]!.real).toBeCloseTo(66, 9)
    const c = savingChange(years[0]!, years.at(-1)!)
    expect(c.salary + c.expense).toBeCloseTo(c.total, 12)
    expect(c.salary).toBeGreaterThan(0); expect(c.expense).toBeLessThan(0)
    expect(savingYears(list.filter((_, i) => i !== 15), () => null).map(y => y.month)).toEqual(['2024-12', '2025-01', '2025-02', '2025-03'])
  })
  it('dayanıklılık: para biterse sonradan maaş gelse de canlanmaz', () => {
    const [same, cut, fall, all] = resilience({ portfolio: 100, salary: 50, expenses: 40, months: 6, without: 3, shock: 0.5, extra: 5 })
    expect(same!.balances.at(-1)).toBe(160)
    expect(cut!.emptyAt).toBe(3); expect(cut!.balances.at(-1)).toBe(0)
    expect(fall!.balances[1]).toBe(60)
    expect(all!.emptyAt).toBe(2)
  })
})

describe('küçük parçalar', () => {
  it('TL, döviz ve emtia payları bire tamamlanır; TL payı yazılmamışsa hesaplanmaz', () => {
    const own = [{ ...accounts[0]!, assetClass: 'Emtia', tlShare: 0.25 }, { ...accounts[1]!, tlShare: 1 }, accounts[2]!], last = months([0]).at(-1)!
    expect(currencySplit(last, own)).toEqual({ tl: 0.55, foreign: expect.closeTo(0, 9), commodity: 0.45 })
    expect(currencySplit(last, [{ ...own[0]!, tlShare: null }, own[1]!])).toBeNull()
  })
  it('ağırlık denemesi yüzdeleri kendi toplamına oranlar; TL varlığa kur riski ekler', () => {
    const plan = startRiskPlan(), currency = { risk: 0.2, share: new Map<string, number>() }
    const half = tryWeights(plan, new Map([['ETF', 25], ['Emtia', 25]]), currency)!, whole = tryWeights(plan, new Map([['ETF', 50], ['Emtia', 50], ['Kripto', 0]]), currency)!
    expect(half.risk).toBeCloseTo(whole.risk, 12)
    expect(half.expected).toBeCloseTo(0.055, 9)
    expect(tryWeights(plan, new Map([['BIST', 100]]), currency)!.currencyShare).not.toBe(0)
    expect(tryWeights(plan, new Map([['BIST', 100]]), { risk: 0.2, share: new Map([['BIST', 0]]) })!.currencyShare).toBe(0)
  })
  it('yüzde işareti sayıdan önce, artı ve eksi ondan önce gelir', () => {
    expect([percent(0.1234), percent(-0.056), percent(0), share(0.25678), share(-0.5, 0), points(-0.033), compact(4321), compact(950)]).toEqual(['+%12,3', '-%5,6', '%0,0', '%25,7', '-%50', '-3,3\u00a0puan', '4,3\u00a0B', '950'])
  })
  it('gizliyken tutar yazılmaz, oran yazılır', () => {
    setMasked(true)
    expect([usd(1234), signedUsd(-5), compact(20000), percent(0.1)]).toEqual(['•••\u00a0$', '•••\u00a0$', '•••', '+%10,0'])
    setMasked(false)
    expect(usd(1234)).toBe('1.234\u00a0$')
  })
})
