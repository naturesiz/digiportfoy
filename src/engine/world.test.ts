import { expect, test } from 'vitest'
import { loanResult, presentValue } from './loans'
import type { Loan } from './plans'
import { fairRates, goldGram, goldOunce, lastGoldMonth, longTrCpi, longUsCpi, longUsdTry, monthlyGold, monthRange, OUNCE, rateYears, sp500Change } from './world'

test('uzun seriler 2003’ten son aya kadar kesintisizdir ve ek yerinde sıçramaz', () => {
  for (const series of [goldOunce, longUsdTry, longTrCpi, longUsCpi]) {
    const values = monthRange('2003-01', '2026-06').map(series)
    expect(values.every(v => v !== null && v > 0)).toBe(true)
  }
  // Aralık 2019 – Ocak 2020: kur kaynağı ve TÜFE serisi değişir.
  expect(longUsdTry('2020-01')! / longUsdTry('2019-12')! - 1).toBeCloseTo(0.013, 2)
  expect(longTrCpi('2020-01')! / longTrCpi('2019-12')! - 1).toBeCloseTo(0.0135, 3)
  // Resmî yıllık TÜFE: 2022 sonunda %64,27.
  expect(longTrCpi('2022-12')! / longTrCpi('2021-12')! - 1).toBeCloseTo(0.6427, 2)
  expect(sp500Change('2020-03')).toBeCloseTo(-0.125, 2)
  expect(sp500Change('2099-01')).toBeNull()
})
test('gram altın ons fiyatından ve kurdan gelir', () => {
  expect(goldGram('2024-01', 'USD')).toBeCloseTo(goldOunce('2024-01')! / OUNCE, 9)
  expect(goldGram('2024-01', 'TRY')).toBeCloseTo(goldOunce('2024-01')! / OUNCE * longUsdTry('2024-01')!, 9)
  expect(goldGram('2099-01', 'USD')).toBeNull()
  expect(lastGoldMonth >= '2026-11').toBe(true)
})
test('her ay altın: gram, maliyet ve değer; fiyatsız ay atlanır', () => {
  const price: Record<string, number> = { '2024-01': 50, '2024-02': 100, '2024-04': 80 }, list = monthlyGold('2024-01', '2024-04', 100, m => price[m] ?? null)
  expect(list.map(m => m.month)).toEqual(['2024-01', '2024-02', '2024-04'])
  expect(list.at(-1)).toMatchObject({ grams: 4.25, cost: 300, value: 340 })
})
test('enflasyona göre kur başlangıçta gerçek kurdur', () => {
  const list = fairRates('2015-01')
  expect(list[0]!.fair).toBeCloseTo(list[0]!.actual, 9)
  const r = list.find(x => x.month === '2020-12')!
  expect(r.fair).toBeCloseTo(longUsdTry('2015-01')! * (longTrCpi('2020-12')! / longTrCpi('2015-01')!) / (longUsCpi('2020-12')! / longUsCpi('2015-01')!), 9)
  const years = rateYears(list)
  expect(years[0]).toMatchObject({ year: '2015', month: '2015-12' })
  expect(years.find(y => y.year === '2022')!.turkey).toBeCloseTo(0.6427, 2)
  expect(fairRates('1990-01')).toEqual([])
})
test('kredinin altınla sonucu ve net bugünkü değeri', () => {
  const loan: Loan = { id: 'k', name: 'k', month: '2025-01', principal: 1000, monthlyRate: 0, months: 2, usdTry: 20, updatedAt: 0 }, cpi = () => ({ value: 100, estimated: false })
  const market = { rates: { '2025-02': { average: 20, end: 20 }, '2025-03': { average: 25, end: 25 } }, usdTry: 25, usCpi: cpi, trCpi: cpi }
  // Gramı 1 dolarken 50 gram alınır; taksitler 2 dolardan 12,5 ve 10 gram öder.
  expect(loanResult(loan, '2025-03', { ...market, goldUsd: m => m === '2025-01' ? 1 : 2 }).gold).toEqual({ received: 50, paid: 22.5, left: 0, gain: 27.5 })
  expect(loanResult(loan, '2025-03', market).gold).toBeNull()
  expect(presentValue(loan, 0)).toEqual({ value: 1000, gain: 0, yearly: 0 })
  const real: Loan = { ...loan, principal: 100_000, monthlyRate: 0.03, months: 24 }
  // Değer kaybı kredinin bileşik faizine eşitse ne kâr ne zarar; erken kapatmak bunu değiştirmez.
  expect(presentValue(real, 1.03 ** 12 - 1).gain).toBeCloseTo(0, 6)
  expect(presentValue({ ...real, closed: '2025-08' }, 1.03 ** 12 - 1).gain).toBeCloseTo(0, 6)
  expect(presentValue(real, 0.6).gain).toBeGreaterThan(0)
})
