import { expect, test } from 'vitest'
import { byNewest, planParts, runningBalance, type BudgetEntry, type BudgetItem } from './budget'
import { expenseGrowth, marginBuckets, type CashMonth } from './cashflow'
import { goalProgress, goalYears } from './goal'
import { oddMonths } from './history'
import { accountResults, classMonths, classResults, computeMonths, shiftMonth, splitFrom } from './months'
import { planSchema, retirementPlanSchema, type GoalPlan } from './plans'
import { lastChange, withPrevious } from './prices'
import { growthTo, retirement, segments, wealthMonths, wealthPath } from './retirement'
import { currencyDays, gauges, outlook, type RiskModel } from './risk'
import type { Account, Asset, Month } from './types'
import { bitcoin, depositBreakEven, FIRST_MONTH, goldOunce, homeGrowth, linearFit, longTrCpi, longUsCpi, longUsdTry, monthRange } from './world'

const month = (m: string, rows: Array<[string, number, number]>, salary: number | null = null, expenses: number | null = null, open: number | null = null): Month => ({
  month: m, usdTry: null, prices: [], salary, expenses, statedReturn: null, note: '', updatedAt: 1,
  rows: rows.map(([accountId, contribution, close]) => ({ accountId, open, contribution, withdrawal: 0, transfer: 0, close })),
})
const account = (id: string, assetClass: string): Account => ({ id, name: id, assetClass, tlShare: 0, updatedAt: 1 })
const asset: Asset = { id: 'x', ticker: 'X', name: 'X', assetClass: 'A', currency: 'TRY', price: 100, priceDate: '2026-02-10', updatedAt: 1 } as Asset

test('önceki fiyat yalnız fiyat günü ilerleyince değişir', () => {
  const next = withPrevious({ ...asset, price: 110, priceDate: '2026-02-12' }, asset)
  expect(next.previous).toEqual({ price: 100, date: '2026-02-10' })
  // Aynı gün düzeltme ve pencerenin öncekini taşımaması bilgiyi silmez.
  const { previous: _, ...bare } = next
  expect(withPrevious({ ...bare, price: 120 }, next).previous).toEqual({ price: 100, date: '2026-02-10' })
  expect(withPrevious({ ...next, currency: 'USD' }, next).previous).toBeNull()
  expect(lastChange(next, [])).toEqual({ rate: expect.closeTo(0.1, 9), since: '2026-02-10' })
  const closing = { ...month('2026-01', []), prices: [{ assetId: 'x', price: 80, fx: 40 }] }
  expect(lastChange(asset, [closing])).toEqual({ rate: 0.25, since: '2026-01-31' })
  expect(lastChange(next, [closing])!.since).toBe('2026-02-10')
  expect(lastChange(asset, [])).toBeNull()
})

test('hesap ve sınıf dökümü aynı toplama çıkar', () => {
  const accounts = [account('a', 'BIST'), account('b', 'BIST'), account('c', 'Kripto')]
  const results = computeMonths([month('2026-01', [['a', 0, 110], ['b', 0, 100], ['c', 0, 50]], null, null, 100), month('2026-02', [['a', 10, 132], ['b', 0, 90], ['c', 0, 60]])])
  const byAccount = accountResults(results, accounts), byClass = classResults(results, accounts), a = byAccount.find(g => g.account.id === 'a')!
  expect(a).toMatchObject({ close: 132, month: 12, monthBase: 120, monthRate: 0.1, year: 22 })
  expect(a.yearRate).toBeCloseTo(1.1 * 1.1 - 1)
  for (const key of ['close', 'month', 'year'] as const) expect(byAccount.reduce((s, g) => s + g[key], 0)).toBeCloseTo(byClass.reduce((s, g) => s + g[key], 0))
  const table = classMonths(results, accounts)
  expect(table.months).toEqual(['2026-01', '2026-02'])
  expect(table.rows.map(r => r.assetClass)).toEqual(['BIST', 'Kripto'])
  expect(table.rows[0]!.cells[1]).toEqual({ close: 222, result: 2, rate: expect.closeTo(2 / 220, 9) })
})

test('göstergeler ve kur günleri', () => {
  const model = { expected: 0.09, risk: 0.2, sharpe: 0.4, correlation: 0.35, diversification: 1.05 } as RiskModel
  expect(gauges(model, null).map(g => g.state)).toEqual(['good', 'poor', 'fair', 'good', 'poor'])
  expect(currencyDays(0.2, 252)).toBeCloseTo(0.2)
  expect(currencyDays(0.2, 63)).toBeCloseTo(0.1)
})

test('gider artışı, marj dağılımı ve kontrol edilecek aylar', () => {
  const cash = [{ expenses: 100, margin: -0.5 }, { expenses: 150, margin: 0.1 }, { expenses: 75, margin: 1 }] as CashMonth[]
  expect(expenseGrowth(cash)).toEqual([null, 0.5, -0.5])
  const buckets = marginBuckets(cash)
  expect(buckets.reduce((s, b) => s + b.count, 0)).toBe(3)
  expect([buckets[0]!.count, buckets.at(-1)!.count]).toEqual([1, 1])
  const results = computeMonths(Array.from({ length: 8 }, (_, i) => month(shiftMonth('2026-01', i), [['a', 0, 100]], i === 6 ? null : 1000, i === 7 ? 1200 : 100, i ? null : 100)))
  const odd = oddMonths(results, String)
  expect(odd.map(o => o.month)).toEqual(['2026-08', '2026-08', '2026-07'])
  expect(odd.at(-1)!.text).toBe('Maaş yazılmamış')
})

test('ay ay emeklilik yolu bölümlere ve paylara ayrılır', () => {
  const p = retirementPlanSchema.parse({ id: 'retirement', birth: '1980-01', retireAt: '2030-01', endAge: 60, monthlySpend: 1000, returns: [0, 0.03, 0.05], pension: 400, pensionAge: 55, reserve: 0, contribution: 5000, updatedAt: 1 })
  const r = retirement(computeMonths([month('2026-01', [['a', 0, 50000]], null, null, 50000)]), p, () => null)!
  const months = wealthMonths(r, p, 0.03), path = wealthPath(r, p, 0.03)
  expect(months).toHaveLength(14 * 12)
  expect(path.at(-1)!.value).toBeCloseTo(months.at(-1)!.value, 6)
  for (const m of months) expect(m.open + m.gain + m.flow).toBeCloseTo(m.value, 6)
  const parts = segments(months, p, [{ from: '2028-01', name: 'İki' }])
  expect(parts.map(s => [s.name, s.from, s.months])).toEqual([['Birikim', '2026-02', 23], ['İki', '2028-01', 25], ['Emeklilik', '2030-02', 59], ['Emekli maaşıyla', '2035-01', 61]])
  parts.slice(1).forEach((s, i) => expect(s.open).toBeCloseTo(parts[i]!.close, 6))
  const way = growthTo(months, 100_000)!
  expect(way.start + way.added + way.gained).toBeGreaterThanOrEqual(100_000)
  expect(way.added).toBeCloseTo(monthRange('2026-02', way.month).length * 5000, 6)
  expect(growthTo(months, 1e9)).toBeNull()
  // Para biterse son çekim eldeki kadardır.
  const poor = wealthMonths(r, { ...p, monthlySpend: 50_000 }, 0)
  expect(poor.at(-1)!.value).toBe(0)
  expect(poor.at(-1)!.open + poor.at(-1)!.flow).toBeCloseTo(0, 6)
})

test('hedefte yıllara ayrı getiri; ilk satır yılın kalan ayları', () => {
  const plan: GoalPlan = { id: 'goal', yearReturn: 0.1, monthlySaving: 100, yearRates: { '2027': 0 }, updatedAt: 1 }
  expect(planSchema.parse(plan)).toEqual(plan)
  const years = goalYears({ month: '2026-10', close: 1000 }, plan, null, 3)
  expect(years.map(y => [y.year, y.months, y.rate])).toEqual([['2026', 2, 0.1], ['2027', 12, 0], ['2028', 12, 0.1]])
  expect(years[1]!.gain).toBeCloseTo(0)
  expect(years[1]!.close).toBeCloseTo(years[0]!.close + 1200)
  const results = computeMonths([month('2027-01', [['a', 0, 1100]], null, null, 1000)])
  expect(goalProgress(results, plan)).toMatchObject({ target: 0, due: 0, yearEnd: 2200 })
})

test('1993’ten beri seriler kesintisizdir; ev fiyatı, doğru ve başa baş kur', () => {
  for (const series of [goldOunce, longUsdTry, longTrCpi, longUsCpi]) expect(monthRange(FIRST_MONTH, '2026-06').map(series).every(v => v !== null && v > 0)).toBe(true)
  expect(longUsCpi('1926-06')).toBeCloseTo(17.7, 1)
  expect(bitcoin.usd > 0 && bitcoin.date >= '2026-12-01').toBe(true)
  const homes = homeGrowth(10)!
  expect((1 + homes.nominal) / (1 + homes.real) - 1).toBeGreaterThan(0.1)
  expect(homes.america).not.toBeNull()
  expect(homeGrowth(20)).toBeNull()
  const fit = linearFit([1, 3, 5])!
  expect([fit.slope, fit.at(4)]).toEqual([2, 9])
  expect(linearFit([1])).toBeNull()
  expect(depositBreakEven(0.365, 0.1, 40, 100)).toMatchObject({ gain: expect.closeTo(0.09, 9), rate: expect.closeTo(43.6, 9) })
})

test('bütçede her kayıttan sonra kalan ve planın parçaları', () => {
  const items = [{ id: 'm', kind: 'income', currency: 'USD' }, { id: 'g', kind: 'expense', currency: 'TRY' }, { id: 's', kind: 'saving', currency: 'TRY' }] as BudgetItem[]
  const entry = (id: string, itemId: string, date: string, amount: number): BudgetEntry => ({ id, itemId, date, month: date.slice(0, 7), amount, note: '', updatedAt: 1 })
  const entries = [entry('10', 's', '2026-01-02', 50), entry('9', 'g', '2026-01-02', 30), entry('1', 'm', '2026-01-01', 10)]
  const { after, balance } = runningBalance(entries, items, (v, c) => c === 'USD' ? v * 40 : v)
  expect([...after]).toEqual([['1', 400], ['9', 370], ['10', 320]])
  expect(balance).toBe(320)
  expect(entries.toSorted(byNewest).map(e => e.id)).toEqual(['10', '9', '1'])
  expect(planParts(100, 130)).toEqual([100, 0, 30])
  expect(planParts(100, 40)).toEqual([40, 60, 0])
})

test('aylık ve yıllık tahmin aynı modelden çıkar', () => {
  const { month: m, year } = outlook({ expected: 0.1, risk: 0.2, monthlyRisk: 0.2 / Math.sqrt(12), sharpe: 0.3, monthlySharpe: 0.3 / Math.sqrt(12) })
  expect([year.low, year.high, year.bad]).toEqual([expect.closeTo(-0.1), expect.closeTo(0.3), expect.closeTo(-0.229)])
  expect(year.lossChance).toBeCloseTo(0.3085, 3)
  expect((1 + m.expected) ** 12).toBeCloseTo(1.1)
  expect(m.lossChance).toBeGreaterThan(year.lossChance)
})

test('önümüzdeki yıllar son çalışma ayında biter', () => {
  const plan: GoalPlan = { id: 'goal', yearReturn: 0, monthlySaving: 100, updatedAt: 1 }, last = { month: '2026-10', close: 1000 }
  const years = goalYears(last, plan, '2028-03')
  expect(years.map(y => [y.year, y.months, y.saved])).toEqual([['2026', 2, 200], ['2027', 12, 1200], ['2028', 3, 300]])
  expect(goalYears(last, plan, '2026-10', 2)).toHaveLength(2)
})

test('sınıfların ayrı yazılmaya başladığı ay bulunur', () => {
  const accounts = [{ id: 'eski', assetClass: 'Karma' }, { id: 'yeni', assetClass: 'BIST' }] as Account[]
  const at = (key: string, rows: Array<[string, number]>) => ({ month: key, rows: rows.map(([accountId, close]) => ({ accountId, close })) }) as ReturnType<typeof computeMonths>[number]
  expect(splitFrom([at('2025-12', [['eski', 10]]), at('2026-01', [['eski', 0], ['yeni', 10]])], accounts)).toBe('2026-01')
  expect(splitFrom([at('2025-12', [['eski', 10]])], accounts)).toBeNull()
})
