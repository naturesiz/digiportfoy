import { expect, it } from 'vitest'
import { liraMonths } from './lira'
import { rateOn } from './market'
import { computeMonths } from './months'
import { accountValues } from './positions'
import { stressTests } from './stress'
import type { Account, Asset, Month, Transaction } from './types'

const month = (key: string, usdTry: number | null, close: number, contribution = 0, open: number | null = null): Month => ({
  month: key, usdTry, prices: [], salary: 100, expenses: 50, statedReturn: 7, note: '', updatedAt: 0,
  rows: [{ accountId: 'a', open, contribution, withdrawal: 0, transfer: 0, close }],
})
const official = { '2025-12': { average: 39, end: 40 }, '2026-01': { average: 41, end: 42 }, '2026-02': { average: 43, end: 44 } }

it('ay kapanışları TL’ye kendi kurlarıyla çevrilir; kurun etkisi getiriye girer', () => {
  const lira = liraMonths([month('2026-01', null, 1000, 0, 1000), month('2026-02', null, 1100, 100)], official)!
  const [jan, feb] = computeMonths(lira.months)
  // Dolar olarak iki ayın da getirisi sıfır; TL kazancı yalnız kurdan gelir.
  expect(jan).toMatchObject({ open: 40_000, close: 42_000, result: 2000 })
  expect(feb!.contribution).toBe(4300)
  expect(feb!.result).toBeCloseTo(1100 * 44 - 1000 * 42 - 4300)
  expect(feb!.record).toMatchObject({ salary: 4300, expenses: 2150, statedReturn: null })
})

it('transferle boşaltılan hesapta TL kârı görünmez', () => {
  const row = (accountId: string, open: number | null, transfer: number, close: number) => ({ accountId, open, contribution: 0, withdrawal: 0, transfer, close })
  const lira = liraMonths([
    { ...month('2026-01', null, 0), rows: [row('a', 500, 0, 500), row('b', 500, 0, 500)] }, { ...month('2026-02', null, 0), rows: [row('a', null, -500, 0), row('b', null, 500, 1000)] },
  ], official)!
  const last = computeMonths(lira.months).at(-1)!
  expect(last.rows.map(r => r.result)).toEqual([0, 1000 * 44 - 1000 * 42])
})

it('kapanışa yazılan kur geçerlidir; hiç kur yoksa TL sonucu verilmez', () => {
  const lira = liraMonths([month('2026-02', 88, 10)], official)!
  expect(lira.rates.end('2026-02')).toBe(88)
  expect(lira.rates.average('2026-02')).toBeCloseTo(86)
  expect(liraMonths([month('2019-05', null, 10)], official)).toBeNull()
})

it('günün kuru yoksa önceki iş gününün kuru gelir', () => {
  const rates = { '2026-01-02': 43 }
  expect(rateOn(rates, '2026-01-04')).toEqual({ date: '2026-01-02', rate: 43 })
  expect(rateOn(rates, '2026-01-01')).toBeNull()
  expect(rateOn(rates, '2026-02-20')).toBeNull()
  expect(rateOn(rates, '')).toBeNull()
})

it('hesabın ürün değeri iki para biriminde bulunur; fiyatı eksikse bilinmez', () => {
  const asset = (id: string, currency: string, price: number | null, priceFx: number): Asset => ({ id, ticker: id, name: id, assetClass: 'BIST', currency, price, priceFx, priceDate: null, updatedAt: 0 })
  const buy = (assetId: string, accountId: string): Transaction => ({ id: assetId, date: '2026-01-02', type: 'buy', accountId, toAccountId: null, assetId, quantity: 10, price: 1, fee: 0, currency: 'USD', fx: 1, usdTry: 40, note: '', seq: 1, updatedAt: 0 })
  const assets = [asset('t', 'TRY', 80, 40), asset('u', 'USD', 3, 1), asset('x', 'USD', null, 1)], all = [buy('t', 'a'), buy('u', 'a'), buy('x', 'b')]
  expect([...accountValues(all, assets)]).toEqual([['a', 50], ['b', null]])
  expect(accountValues(all, assets, undefined, 'TRY', 50).get('a')).toBe(800 + 1500)
})

it('dolar artışı dolar bazında kayıp, TL bazında kazançtır', () => {
  const accounts: Account[] = [{ id: 'a', name: 'a', assetClass: 'Kripto', tlShare: 0.5, updatedAt: 0 }]
  const [r] = computeMonths([month('2026-01', 40, 1000, 0, 1000)])
  expect(stressTests(r!, accounts).map(s => s.label)).toContain('Dolar %20 artarsa')
  expect(stressTests(r!, accounts, 'TRY')).toMatchObject([{ label: 'Kripto %50 düşerse', loss: -500 }])
})
