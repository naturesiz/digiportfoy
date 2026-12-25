import { describe, expect, it } from 'vitest'
import { startRiskPlan, riskModel, targetRows, withProperty } from './risk'
import { sectorName, sectorOf } from './sectors'
import { bySpan, indexTwin, periodReport, priceSteps } from './trades'
import type { Asset, Month, Transaction } from './types'
import { sp500At } from './world'

const asset: Asset = { id: 'a', ticker: 'A', name: 'A', assetClass: 'BIST', currency: 'TRY', price: 60, priceFx: 40, priceDate: '2025-06-10', updatedAt: 1 }
let n = 0
const tx = (date: string, type: Transaction['type'], quantity: number, price: number, extra: Partial<Transaction> = {}): Transaction =>
  ({ id: 't' + ++n, date, type, accountId: 'h', toAccountId: null, assetId: ['deposit', 'withdraw'].includes(type) ? null : 'a', quantity, price, fee: 0, currency: 'USD', fx: 1, usdTry: 30, note: '', seq: n, updatedAt: 1, ...extra })

describe('tarih aralığı raporu', () => {
  const list = [tx('2024-12-31', 'deposit', 500, 1), tx('2024-12-31', 'buy', 10, 10, { fee: 5 }), tx('2025-01-01', 'deposit', 200, 1), tx('2025-02-01', 'withdraw', 50, 1),
    tx('2025-03-01', 'sell', 4, 15, { fee: 2 }), tx('2025-03-02', 'income', 7, 1), tx('2025-04-01', 'sell', 1, 20, { usdTry: null })]
  it('iki günü de sayar, aralık dışını saymaz', () => {
    const r = periodReport(list, [asset], '2025-01-01', '2025-03-02', 'USD')
    expect(r).toMatchObject({ deposit: { count: 1, sum: 200 }, withdraw: { count: 1, sum: 50 }, buy: { count: 0, sum: 0 }, sell: { count: 1, sum: 60 }, income: { count: 1, sum: 7 }, fees: 2, unknown: 0 })
    // Maliyeti aralıktan önceki alıştan gelir: 4 × 15 − 2 − 4 × 10,5.
    expect(r.realised).toBeCloseTo(16, 10)
  })
  it('kuru yazılmayan işlem TL toplamına girmez ve söylenir', () => {
    expect(periodReport(list, [asset], '2025-01-01', '2025-12-31', 'TRY')).toMatchObject({ sell: { count: 2, sum: 1800 }, unknown: 1, realised: null })
  })
  it('aylara göre toplar', () => { expect(bySpan(list, 'USD', 7).rows.get('2025-03')).toEqual([0, 60, 7]) })
})

it('endeks ikizi satışta aynı oranda küçülür', () => {
  const level = (d: string) => d < '2025-02-01' ? 100 : d < '2025-06-01' ? 125 : 200
  const twin = indexTwin([tx('2025-01-05', 'buy', 10, 10), tx('2025-02-05', 'buy', 10, 12.5), tx('2025-03-05', 'sell', 10, 30)], 'a', level, '2025-06-10')!
  expect(twin.cost).toBeCloseTo(112.5, 10)
  expect(twin.value).toBeCloseTo(200, 10) // (1 + 1) birimin yarısı × 200
  expect(indexTwin([tx('2025-01-05', 'buy', 1, 10), tx('2025-02-05', 'sell', 1, 10)], 'a', level, '2025-06-10')).toBeNull()
})

it('S&P 500 ay içinde iki ay sonu arasında kalır', () => {
  const start = sp500At('2024-01-31')!, end = sp500At('2024-02-29')!, middle = sp500At('2024-02-15')!
  expect(middle).toBeGreaterThan(Math.min(start, end)); expect(middle).toBeLessThan(Math.max(start, end))
  expect(sp500At('2099-01-01')).toBeGreaterThan(0)
})

it('fiyatın seyri alış, ay sonu ve son fiyatı seçilen birimde sıralar', () => {
  const month = { month: '2025-05', prices: [{ assetId: 'a', price: 50, fx: 38 }] } as unknown as Month
  const buy = tx('2025-05-02', 'buy', 1, 45, { currency: 'TRY', fx: 36, usdTry: 36 })
  expect(priceSteps(asset, [buy], [month], 'TRY', () => 38, 40)).toEqual([{ date: '2025-05-02', price: 45, type: 'buy' }, { date: '2025-05-31', price: 50, type: null }, { date: '2025-06-10', price: 60, type: null }])
  const usd = priceSteps(asset, [buy], [month], 'USD', () => 38, 40).map(s => s.price); [1.25, 50 / 38, 1.5].forEach((v, i) => expect(usd[i]).toBeCloseTo(v, 10))
})

it('sektör yazılmamışsa sınıftan anlaşılır, hissede boş kalır', () => {
  expect([sectorOf(asset), sectorOf({ ...asset, assetClass: 'Kripto' }), sectorOf({ ...asset, sector: 'Ulaşım' })]).toEqual([null, 'Kripto', 'Ulaşım'])
  expect([sectorName('Aviation'), sectorName(' Tarım ')]).toEqual(['Ulaşım', 'Tarım'])
})

it('hedef dağılım: hedefi olmayan sınıfın hedefi sıfırdır', () => {
  const plan = startRiskPlan(), weights = new Map([['BIST', 60], ['Kripto', 40]])
  expect(targetRows(plan, weights)).toBeNull()
  const aimed = { ...plan, classes: plan.classes.map(c => c.name === 'BIST' ? { ...c, target: 0.3 } : c.name === 'Emtia' ? { ...c, target: 0.7 } : c) }
  expect(targetRows(aimed, weights)!.map(r => [r.name, Math.round(r.gap * 100)])).toEqual([['Emtia', 70], ['BIST', -30], ['Kripto', -40]])
})

it('mülk riske katılınca tablo tutarlı kalır', () => {
  const model = riskModel(withProperty(startRiskPlan()), new Map([['BIST', 50], ['Mülk', 50]]))!
  expect('risk' in model && model.risk).toBeCloseTo(Math.hypot(0.5 * 0.35, 0.5 * 0.08), 10)
})
