import { expect, test } from 'vitest'
import { cashMonths, cashSummary } from './cashflow'
import { expenseMonths, expensesBy, purchases, readExpenseCsv, tidyHolders } from './expenses'
import { balanceAfter, payment } from './finance'
import { goalProgress } from './goal'
import { housePlan } from './house'
import { lifetimeCost, loanResult, projectedRate } from './loans'
import { classResults, computeMonths, shiftMonth } from './months'
import { versusMarket, yearPeriods } from './periods'
import { retirementPlanSchema, type RiskPlan } from './plans'
import { futureValue, retirement, wealthPath } from './retirement'
import { classWeights, measuredRisk, riskAtCorrelation, riskModel, startRiskPlan, validCorrelation, type RiskModel } from './risk'
import { stressTests } from './stress'
import type { Account, Month } from './types'

const month = (m: string, rows: Array<[string, number, number]>, salary: number | null = null, expenses: number | null = null, open: number | null = null): Month => ({
  month: m, usdTry: null, prices: [], salary, expenses, statedReturn: null, note: '', updatedAt: 1,
  rows: rows.map(([accountId, contribution, close]) => ({ accountId, open, contribution, withdrawal: 0, transfer: 0, close })),
})
const account = (id: string, assetClass: string, tlShare: number | null): Account => ({ id, name: id, assetClass, tlShare, updatedAt: 1 })
const plan: RiskPlan = { id: 'risk', riskFree: 0.02, updatedAt: 1, classes: [{ name: 'A', expected: 0.10, risk: 0.20 }, { name: 'B', expected: 0.04, risk: 0.10 }], correlation: [[1, 0.5], [0.5, 1]] }
const model = (...args: Parameters<typeof riskModel>) => riskModel(...args) as RiskModel

test('iki sınıflı portföyün riski elle hesapla aynı', () => {
  const r = model(plan, new Map([['A', 60], ['B', 40]]))
  expect(r.expected).toBeCloseTo(0.076)
  expect(r.risk).toBeCloseTo(Math.sqrt(0.12 ** 2 + 0.04 ** 2 + 2 * 0.5 * 0.12 * 0.04))
  expect(r.sharpe).toBeCloseTo(0.056 / r.risk)
  expect(r.monthlySharpe).toBeCloseTo(r.sharpe! / Math.sqrt(12))
  expect(r.diversification).toBeCloseTo(0.16 / r.risk)
  // Sınıfın kendisiyle korelasyonu ortalamaya girmez.
  expect(r.correlation).toBeCloseTo(0.5)
  expect(r.parts.reduce((s, p) => s + p.contribution, 0)).toBeCloseTo(1)
  expect(r.currencyShare).toBe(0)
  expect(riskModel(plan, new Map([['A', 1], ['Altın', 1]]))).toEqual({ missing: ['Altın'] })
})

test('kur riski TL payı kadar ve bütün sınıflarda birlikte işler', () => {
  const quiet: RiskPlan = { ...plan, classes: plan.classes.map(c => ({ ...c, risk: 0 })) }
  const r = model(quiet, new Map([['A', 60], ['B', 40]]), { risk: 0.2, share: new Map([['A', 1], ['B', 0.5]]) })
  expect(r.risk).toBeCloseTo(0.2 * (0.6 + 0.4 * 0.5))
  expect(r.currencyShare).toBeCloseTo(1)
  // Tek TL varlık: Numbers'taki √(σ² + kur² − 2·0,3·σ·kur).
  expect(model(plan, new Map([['A', 1]]), { risk: 0.15, share: new Map([['A', 1]]) }).risk).toBeCloseTo(Math.sqrt(0.2 ** 2 + 0.15 ** 2 - 0.6 * 0.2 * 0.15))
})

test('korelasyon arttıkça risk artar; tutarsız tablo reddedilir', () => {
  const w = new Map([['A', 60], ['B', 40]]), at = [0, 0.3, 0.6, 1].map(l => riskAtCorrelation(plan, w, l)!)
  expect(at).toEqual(at.toSorted((a, b) => a - b))
  expect(at[3]).toBeCloseTo(0.16)
  expect(validCorrelation(startRiskPlan().correlation)).toBe(true)
  expect(validCorrelation([[1, 0.9, -0.9], [0.9, 1, 0.9], [-0.9, 0.9, 1]])).toBe(false)
})

test('ölçülen beta ve fark katkıdan etkilenmez', () => {
  let close = 1000
  const moves = Array.from({ length: 14 }, (_, i) => (i % 3 - 1) / 50)
  const results = computeMonths(moves.map((m, i) => { const add = i * 100; close = (close + add) * (1 + m / 2 + 0.001); return month(shiftMonth('2025-01', i), [['a', add, close]], null, null, i ? null : 1000) }))
  const r = measuredRisk(results, 0.04, m => moves[(Number(m.slice(0, 4)) - 2025) * 12 + Number(m.slice(5)) - 1]!)!
  expect(r.beta!.value).toBeCloseTo(0.5)
  expect(r.versus!.monthly).toBeCloseTo(0.001 - moves.reduce((a, b) => a + b) / 14 / 2)
})

test('senaryolar tutar ve TL payıyla çarpılır, mülk girmez', () => {
  const accounts = [account('a', 'BIST', 1), account('b', 'Kripto', 0), account('ev', 'Mülk', 1)]
  const [r] = computeMonths([month('2026-01', [['a', 0, 1200], ['b', 0, 500], ['ev', 0, 9000]], null, null, 1)], new Set(['ev']))
  expect(classWeights(r!, accounts)).toEqual(new Map([['BIST', 1200], ['Kripto', 500]]))
  const s = Object.fromEntries(stressTests(r!, accounts).map(x => [x.label, x.loss]))
  expect(s['Dolar %20 artarsa']).toBeCloseTo(-200)
  expect(s['BIST %30 düşerse']).toBeCloseTo(-360)
  expect(s['Hepsi aynı anda olursa']).toBeCloseTo(1200 * 0.7 / 1.2 + 250 - 1700)
})

test('hedef: getiri işler, birikim ay sonunda eklenir; önde olunan ay sayılır', () => {
  const goal = { id: 'goal' as const, yearReturn: 0.01, monthlySaving: 100, updatedAt: 1 }
  const g = goalProgress(computeMonths([month('2026-01', [['a', 0, 1350]], null, null, 1000), month('2026-02', [['a', 0, 1500]])]), goal)!
  const m = 1.01 ** (1 / 12)
  expect(g.path[1]).toBeCloseTo((1000 * m + 100) * m + 100)
  expect(g.target).toBeCloseTo(10)
  expect(g.earned).toBe(500)
  expect(g.lead).toBe(3)
  expect(goalProgress(computeMonths([month('2026-01', [['a', 0, 1000]], null, null, 1000), month('2026-02', [['a', 0, 1050]])]), goal)!.lead).toBe(-2)
})

test('dönem getirileri toplanmaz, işletilir', () => {
  const r = computeMonths([month('2026-01', [['a', 0, 110]], null, null, 100), month('2026-02', [['a', 0, 121]]), month('2026-04', [['a', 0, 121]])])
  const [y] = yearPeriods(r)
  expect(y!.quarters[0]!.rate).toBeCloseTo(0.21)
  expect(y!.quarters[2]).toBeNull()
  // Mart eksik; yılın oranı uydurulmaz.
  expect(y!.total.rate).toBeNull()
  const v = versusMarket(r.slice(0, 2), [m => m === '2026-01' ? 0.05 : null, () => 0.01])
  expect([v[0]!.others[0], v[1]!.others[0]]).toEqual([105, null])
  expect(v[1]!.others[1]).toBeCloseTo(102.01)
  expect(v[1]!.own).toBeCloseTo(121)
})

test('sınıfın yıl oranı katkıyı kâr saymaz', () => {
  const r = computeMonths([month('2026-01', [['a', 100, 220]], null, null, 100), month('2026-02', [['a', 0, 242]])])
  const [c] = classResults(r, [account('a', 'BIST', 1)])
  expect(c!.year).toBe(42)
  expect(c!.yearRate).toBeCloseTo(0.21)
})

test('tasarruf oranı toplam tutardan çıkar, inip çıkan gider artış sayılmaz', () => {
  const list: Month[] = []
  let close = 1000
  for (let i = 0; i < 8; i++) { close += 100; list.push(month(shiftMonth('2026-01', i), [['a', 100, close]], i ? 1000 : 3000, i % 2 ? 500 : 800, i ? null : 1000)) }
  const results = computeMonths(list), cash = cashMonths(results), s = cashSummary(cash, results)!
  expect(s.savingRate).toBeCloseTo((10000 - 5200) / 10000)
  expect(s.growth).toBeCloseTo(0)
  expect(s.expenseGrowth).toBeCloseTo(0)
  expect(cash[4]!.average).toBeNull()
  expect(cash.at(-1)!.totalSaved).toBe(4800)
})

const cpi = () => ({ value: 100, estimated: false })
test('kredi: taksitler borcu tam kapatır, dolar sonucu ayların kuruyla çıkar', () => {
  expect(payment(1200, 0, 12)).toBe(100)
  expect(balanceAfter(1000, 0.03, 10, 10)).toBe(0)
  const loan = { id: 'k', name: 'k', month: '2025-01', principal: 1200, monthlyRate: 0, months: 12, usdTry: 10, updatedAt: 1 }
  const r = loanResult(loan, '2025-03', { rates: { '2025-02': { average: 20, end: 20 }, '2025-03': { average: 25, end: 25 } }, usdTry: 25, usCpi: cpi, trCpi: cpi })
  expect(r.rows.at(-1)!.balance).toBe(0)
  expect(r.balance).toBe(1000)
  expect(r.usd).toEqual({ received: 120, paid: 9, left: 40, gain: 71 })
  expect(r.realTl!.gain).toBeCloseTo(0)
  const closed = loanResult({ ...loan, closed: '2025-02' }, '2025-03', { rates: { '2025-02': { average: 20, end: 20 }, '2025-03': { average: 25, end: 25 } }, usdTry: 25, usCpi: cpi, trCpi: cpi })
  expect([closed.paidCount, closed.payoff, closed.balance, closed.paidTl, closed.endMonth]).toEqual([1, 1100, 0, 1200, '2025-02'])
  expect(closed.usd).toEqual({ received: 120, paid: 60, left: 0, gain: 60 })
  const missing = loanResult(loan, '2025-03', { rates: { '2025-03': { average: 25, end: 25 } }, usdTry: 25, usCpi: cpi, trCpi: cpi })
  expect(missing.usd).toBeNull()
})

test('emeklilik: sıfır getiride gereken, yıl sayısı kadar harcamadır', () => {
  const p = retirementPlanSchema.parse({ id: 'retirement', birth: '1980-01', retireAt: '2030-01', endAge: 60, monthlySpend: 1000, returns: [0, 0, 0.05], pension: 400, pensionAge: 55, reserve: 5000, contribution: 500, updatedAt: 1 })
  const results = computeMonths([month('2026-01', [['a', 0, 50000]], null, null, 50000)])
  const r = retirement(results, p, () => null)!
  // İlk beş yıl 1.000, sonra emekli maaşı düşülünce 600.
  expect(r.cases[0].required).toBeCloseTo(60 * 1000 + 60 * 600 + 5000, -3)
  expect(r.cases[0].projected).toBe(50000 + 48 * 500)
  expect(futureValue(r.portfolio, r.cases[2].contribution!, 0.05, 48)).toBeCloseTo(r.cases[2].required)
  expect(wealthPath(r, p, 0).at(-1)!.value).toBe(0)
})

test('ev: dört koşulun birlikte sağlandığı ilk ay', () => {
  const p = { id: 'house' as const, homeValue: 1000, downPayment: 500, loan: 0, loanMonths: 12, loanRate: 0, rentTl: 0, rentGrowth: 0, fxGrowth: 0, homeGrowth: 0, portfolioReturn: 0, contribution: 100, buffer: 200, shock: 0.5, pressureLimit: 0, burdenLimit: 0.4, updatedAt: 1 }
  const r = housePlan(p, { month: '2026-01', portfolio: 600, usdTry: 40, salary: null, until: '2028-01' })!
  // (600 + 100n) × 0,5 − 500 ≥ 200
  expect(r.first).toMatchObject({ month: '2026-09', index: 8, portfolio: 1400 })
  expect(r.today.checks.filter(c => c.ok).map(c => c.id)).toEqual(['down', 'pressure'])
  expect(r.end).toMatchObject({ lowest: 900, lowestMonth: '2026-09', month: '2028-01', without: 3000, withHouse: 2500, equity: 1000 })
})

test('kart dökümü: iade düşülür, borç ödemesi ve gelecek taksit sayılmaz', () => {
  const csv = ['Tarih,Açıklama,Tutar (TL),Dönem,Kategori,Taksit', '2026-01-03,Uydurma Market,"1.000,50",2026-01,Market,', '2026-01-04,Uydurma Market iade,"-200,00",2026-01,Market,',
    '2026-01-20,ODEME SUBE KODU,"-5.000,00",2026-01,,', '2026-03-01,Uydurma Eşya,"300,00",2026-03,Ev,2/3'].join('\n')
  const p = readExpenseCsv(csv, '2026-02', 1)
  expect(p.errors).toEqual([])
  const rates = { '2026-01': { average: 40, end: 40 } }
  const [jan, mar] = expenseMonths(p.months, rates, [])
  expect(jan).toMatchObject({ tl: 800.5, refunds: -200, planned: 0 })
  expect(jan!.usd).toBeCloseTo(20.0125)
  expect(mar).toMatchObject({ tl: 0, planned: 300 })
  expect(expensesBy(p.months, 'category', rates)).toEqual([{ label: 'Market', tl: 800.5, usd: jan!.usd, count: 2 }])
  expect(readExpenseCsv('Tarih,Açıklama\n2026-01-01,x', '2026-02', 1).errors[0]).toContain('Tutar (TL)')
})

it('bir alışverişin taksitleri toplanır, iki ayrı alışveriş karışmaz', () => {
  const row = (text: string, own: number, installment: string | null = null) => ({ text, own, installment, date: '2025-03-04' })
  const list = purchases([row("OKUL 600 TL'lik işlemin 1/3 taksidi", 200), row("OKUL 600 TL'lik işlemin 2/3 taksidi", 200), row("OKUL 90 TL'lik işlemin 1/3 taksidi", 30), row('SİGORTA', 10, '1/6'), row('SİGORTA', 10, '2/6'), row('MARKET', 5), row('MARKET', 5)])
  expect(list.map(p => [p.text, p.own, p.parts])).toEqual([['OKUL', 400, 2], ['OKUL', 30, 1], ['SİGORTA', 20, 2], ['MARKET', 5, 0], ['MARKET', 5, 0]])
})
it('büyük harfle yazılmış kart sahibi aynı kişidir', () => {
  const row = (holder: string | null) => ({ date: '', text: 'x', amount: 1, category: null, card: null, holder, installment: null, kind: 'spend' as const })
  const [m] = tidyHolders([{ month: '2025-03', rows: [row('ÖRNEK  İSİM'), row('Örnek İsim'), row(null)], updatedAt: 1 }])
  expect(m!.rows.map(r => r.holder)).toEqual(['Örnek İsim', 'Örnek İsim', null])
})

it('ileri tarihli kredide borç yoktur; kur yılda dörtte bir artar sayılır', () => {
  const cpi = () => null, loan = { id: 'k', name: 'Uydurma', month: '2030-01', principal: 1200, monthlyRate: 0, months: 12, usdTry: null, updatedAt: 1 }
  const r = loanResult(loan, '2029-01', { rates: {}, usdTry: 40, usCpi: cpi, trCpi: cpi })
  expect([r.drawn, r.balance, r.paidCount]).toEqual([false, 0, 0])
  expect(projectedRate(40, '2029-01', '2030-01')).toBeCloseTo(50)
  expect(lifetimeCost(loan, () => 1)).toEqual({ received: 1200, paid: 1200, left: 0, gain: 0 })
  expect(lifetimeCost(loan, m => projectedRate(40, '2029-01', m))!.gain).toBeGreaterThan(0)
})
