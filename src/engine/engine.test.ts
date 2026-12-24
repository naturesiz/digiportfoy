import { assetMonths } from './assetMonths'
import { classResults, computeMonths, flowsFor, propertyIds, shiftMonth, tlShare, yearly } from './months'
import { inferFormat, parseInput, parseNumber, readPriceList } from './numbers'
import { computePositions, totals } from './positions'
import type { Account, Asset, Month, MonthRow, Transaction } from './types'
import { monthlyScore, monthlyScores, type ScoreInput } from './score'
import { monthSchema } from './types'

const SCORES: Array<[string, Partial<ScoreInput> & { result: number }, number]> = [
  ['kazançlı ay', { result: 1000 }, 5.219299610237432],
  ['zarar, birikim karşılıyor', { result: -1500, close: 100500 }, 3.425947515633287],
  ['zarar, birikim yetmiyor', { result: -4000, close: 98000 }, 0],
  ['zarar ve birikim yok', { result: -2000, saving: 0, expenses: 5000, close: 98000 }, 0.3],
  ['gider sıçraması', { result: 500, expenses: 4500, saving: 500, expenseGrowth: 0.6, close: 101000 }, 3.093627348602472],
]

const asset = (id: string, extra: Partial<Asset> = {}): Asset => ({ id, ticker: id, name: id, assetClass: 'Hisse', currency: 'USD', price: null, priceFx: 1, priceDate: null, updatedAt: 0, ...extra })
let n = 0
const tx = (date: string, type: Transaction['type'], quantity: number, price: number, extra: Partial<Transaction> = {}): Transaction => ({
  id: `t${++n}`, date, type, accountId: 'a', toAccountId: null, assetId: 'X', quantity, price, fee: 0, currency: 'USD', fx: 1, usdTry: null, note: '', seq: n, updatedAt: 0, ...extra,
})
const row = (accountId: string, close: number, extra: Partial<MonthRow> = {}): MonthRow => ({ accountId, open: null, contribution: 0, withdrawal: 0, transfer: 0, close, ...extra })
const month = (key: string, rows: MonthRow[], extra: Partial<Month> = {}): Month => ({ month: key, rows, usdTry: null, prices: [], salary: null, expenses: null, statedReturn: null, note: '', updatedAt: 0, ...extra })

describe('maliyet', () => {
  it('satış birim maliyeti değiştirmez', () => {
    const [p] = computePositions([tx('2024-01-01', 'buy', 100, 40), tx('2024-06-01', 'sell', 70, 200)], [asset('X', { price: 300 })])
    expect(p).toMatchObject({ quantity: 30, average: 40, cost: 1200, realised: 70 * 160, unrealised: 30 * 260 })
  })
  it('komisyonu alışta maliyete ekler, satışta hasılattan düşer', () => {
    const [p] = computePositions([tx('2024-01-01', 'buy', 10, 10, { fee: 5 }), tx('2024-01-02', 'sell', 10, 12, { fee: 3 })], [asset('X')])
    expect(p!.realised).toBeCloseTo(120 - 3 - 105)
    expect(p).toMatchObject({ quantity: 0, value: 0, cost: 0 })
  })
  it('iki alışın ağırlıklı ortalamasını alır', () => {
    const [p] = computePositions([tx('2024-01-01', 'buy', 10, 10), tx('2024-02-01', 'buy', 30, 20)], [asset('X')])
    expect(p!.average).toBe(17.5)
    expect(p!.value).toBeNull()
  })
  it('fazla satışı söyler ve hayali kâr yazmaz', () => {
    const [p] = computePositions([tx('2024-01-01', 'buy', 10, 10), tx('2024-01-02', 'sell', 20, 15)], [asset('X')])
    expect(p!.issues).toHaveLength(1)
    expect(p!.realised).toBe(50)
  })
  it('devir önceki geçmişin yerine geçer, sonraki işlemler üstüne eklenir', () => {
    const [p] = computePositions([tx('2024-05-01', 'buy', 5, 30), tx('2024-04-30', 'snapshot', 20, 10), tx('2024-01-01', 'buy', 99, 99)], [asset('X')])
    expect(p).toMatchObject({ quantity: 25, cost: 350 })
  })
  it('TL kârını alış günü kuruyla hesaplar', () => {
    const buy = tx('2024-01-01', 'buy', 10, 100, { usdTry: 30 })
    const a = [asset('X', { price: 90 })]
    expect(computePositions([buy], a)[0]!.unrealised).toBe(-100)
    // Dolarda zarar, TL'de kâr: 900 × 40 − 1000 × 30.
    expect(computePositions([buy], a, 'TRY', undefined, 40)[0]).toMatchObject({ cost: 30000, value: 36000, unrealised: 6000 })
  })
  it('kuru yazılmamış alışta TL sonucunu uydurmaz', () => {
    const p = computePositions([tx('2024-01-01', 'buy', 10, 100)], [asset('X', { price: 90 })], 'TRY', undefined, 40)
    expect(p[0]).toMatchObject({ cost: null, unrealised: null, value: 36000 })
    expect(totals(p).missing).toBe(1)
  })
  it('TL varlığı dolara çevirir', () => {
    const [p] = computePositions([tx('2024-01-01', 'buy', 100, 40, { currency: 'TRY', fx: 20, usdTry: 20 })], [asset('X', { currency: 'TRY', price: 80, priceFx: 40 })])
    expect(p).toMatchObject({ cost: 200, value: 200, unrealised: 0 })
  })
  it('temettüyü toplama katar, ayrıca da verir', () => {
    const [p] = computePositions([tx('2024-01-01', 'buy', 10, 10), tx('2024-02-01', 'sell', 5, 12), tx('2024-03-01', 'income', 7, 1)], [asset('X', { price: 14 })])
    expect(p).toMatchObject({ unrealised: 20, realised: 10, income: 7, total: 37 })
  })
  it('toplam oran toplam maliyete göredir', () => {
    const p = computePositions([tx('2024-01-01', 'buy', 1, 100), tx('2024-01-01', 'buy', 1, 900, { assetId: 'Y' })], [asset('X', { price: 200 }), asset('Y', { price: 900 })])
    expect(totals(p).unrealisedRate).toBeCloseTo(0.1)
  })
})

describe('ürünün aylık sonucu', () => {
  const months = [
    month('2026-01', [row('a', 1)], { usdTry: 40, prices: [{ assetId: 'X', price: 110, fx: 1 }] }),
    month('2026-02', [row('a', 1)], { usdTry: 42, prices: [{ assetId: 'X', price: 120, fx: 1 }] }),
  ]
  const buys = [tx('2026-01-10', 'buy', 10, 100, { usdTry: 39 }), tx('2026-02-10', 'buy', 10, 115, { usdTry: 41 })]
  it('ay içindeki alışı kâr saymaz; alıştan bugüne sonucu ayrı verir', () => {
    const [r] = assetMonths(months[1]!, months, buys, [asset('X')], 'USD')
    expect(r!.change).toBe(2400 - 1100 - 1150)
    expect(r!.position.unrealised).toBe(2400 - 2150)
    expect(r!.changeRate).toBeCloseTo(150 / 2250)
  })
  it('TL karşılığını her ayın kendi kuruyla bulur', () => {
    const [r] = assetMonths(months[1]!, months, buys, [asset('X')], 'TRY')
    expect(r!.change).toBe(2400 * 42 - 1100 * 40 - 1150 * 41)
  })
  it('önceki ay fiyatı yoksa sonuç uydurmaz', () => {
    const [r] = assetMonths(months[1]!, [months[1]!], buys, [asset('X')], 'USD')
    expect(r!.change).toBeNull()
    expect(r!.position.unrealised).toBe(250)
  })
  it('devir ayında aylık değişim vermez, tamamı satılan ürünü o ay gösterir', () => {
    expect(assetMonths(months[0]!, months, [tx('2026-01-31', 'snapshot', 10, 50)], [asset('X')], 'USD')[0]!.change).toBeNull()
    const sold = assetMonths(months[1]!, months, [buys[0]!, tx('2026-02-03', 'sell', 10, 130)], [asset('X')], 'USD')
    expect(sold[0]!.change).toBe(1300 - 1100)
  })
})

describe('ay kapanışı', () => {
  it('önceki kapanıştan açılır; katkı ve transfer getiri değildir', () => {
    const [, r] = computeMonths([
      month('2026-01', [row('a', 1000, { open: 1000 }), row('b', 500, { open: 500 })]),
      month('2026-02', [row('a', 900, { contribution: 100, transfer: -200 }), row('b', 730, { transfer: 200 })]),
    ])
    expect(r!.rows.map(x => x.result)).toEqual([0, 30])
    expect(r).toMatchObject({ open: 1500, close: 1630, result: 30 })
    expect(r!.rate).toBeCloseTo(30 / 1600)
  })
  it('bileşik endeks katkıdan etkilenmez, düşüşü ölçer', () => {
    const r = computeMonths([
      month('2026-01', [row('a', 1100, { open: 1000 })]),
      month('2026-02', [row('a', 2880, { contribution: 2100 })]),
    ])
    expect(r[1]!.index).toBeCloseTo(1.1 * 0.9)
    expect(r[1]!.drawdown).toBeCloseTo(-0.1)
    expect(yearly(r)[0]).toMatchObject({ net: 2100, result: -220 })
  })
  it('yazılmayan hesabı sıfırlamaz, eksik ayı söyler', () => {
    const r = computeMonths([month('2026-01', [row('a', 10, { open: 10 }), row('b', 90, { open: 90 })]), month('2026-03', [row('a', 11)])])[1]!
    expect(r.close).toBe(101)
    expect(r.issues).toHaveLength(2)
  })
  it('dengesiz transferi reddeder', () => {
    expect(monthSchema.safeParse(month('2026-01', [row('a', 1, { transfer: 5 })])).success).toBe(false)
  })
  it('nakit hareketlerinden öneri çıkarır', () => {
    const f = flowsFor('2026-01', [
      tx('2026-01-02', 'deposit', 4000, 1, { assetId: null, currency: 'TRY', fx: 40 }),
      tx('2026-01-03', 'transfer', 50, 1, { assetId: null, toAccountId: 'b' }), tx('2026-02-03', 'deposit', 9, 1, { assetId: null }),
    ])
    expect(f.get('a')).toEqual({ contribution: 100, withdrawal: 0, transfer: -50 })
    expect(f.get('b')!.transfer).toBe(50)
  })
  it('yıl dönümünü geçer', () => {
    expect([shiftMonth('2025-12', 1), shiftMonth('2026-01', -1), shiftMonth('2026-05', -17)]).toEqual(['2026-01', '2025-12', '2024-12'])
  })
})

describe('mülk ve sınıflar', () => {
  const accounts: Account[] = [
    { id: 'a', name: 'A', assetClass: 'ETF', tlShare: 0.5, updatedAt: 0 }, { id: 'b', name: 'B', assetClass: 'Emtia', tlShare: 0, updatedAt: 0 },
    { id: 'ev', name: 'Ev', assetClass: 'Mülk', tlShare: 1, updatedAt: 0 },
  ]
  const months = [
    month('2025-12', [row('a', 100, { open: 90 }), row('b', 100, { open: 100 }), row('ev', 500, { open: 500 })]),
    month('2026-01', [row('a', 60, { transfer: -50 }), row('b', 90), row('ev', 550, { transfer: 50 })]),
  ]
  const results = computeMonths(months, propertyIds(accounts))
  it('mülk toplama girmez; mülke giden para çekimdir, zarar değildir', () => {
    expect(results[1]).toMatchObject({ open: 200, close: 150, withdrawal: 50, contribution: 0, result: 0, property: 550 })
  })
  it('sınıf kârını yalnız o yıl için toplar', () => {
    expect(classResults(results, accounts)).toMatchObject([
      { assetClass: 'Emtia', close: 90, month: -10, year: -10, yearRate: expect.closeTo(-0.1), share: 0.6 }, { assetClass: 'ETF', close: 60, month: 10, year: 10, yearRate: expect.closeTo(0.2), share: 0.4 },
      { assetClass: 'Mülk', close: 550, month: 0, year: 0, yearRate: 0, share: null },
    ])
  })
  it('TL payını değerle ağırlıklandırır, bilinmeyeni uydurmaz', () => {
    expect(tlShare(results[1]!, accounts)).toBeCloseTo(0.2)
    expect(tlShare(results[1]!, [{ ...accounts[0]!, tlShare: null }, accounts[1]!, accounts[2]!])).toBeNull()
  })
})

// Beklenen değerler Numbers formülünün ayrı bir yazımıyla (Python) bulundu; girdiler uydurmadır.
describe('aylık skor', () => {
  const base = { salary: 5000, expenses: 3000, saving: 2000, close: 103000, previousClose: 100000, expenseGrowth: 0.1 }
  it.each(SCORES)('%s', (_, input, expected) => { expect(monthlyScore({ ...base, ...input })).toBeCloseTo(expected, 9) })
  it('maaşı yazılmayan ayı atlar, üç ay dolunca ortalama verir', () => {
    const list = monthlyScores(computeMonths(['2026-01', '2026-02', '2026-03', '2026-04'].map((m, i) =>
      month(m, [row('a', 100 + i, { open: 100 })], i === 1 ? {} : { salary: 50, expenses: 30 }))))
    expect(list.map(s => s.month)).toEqual(['2026-01', '2026-03', '2026-04'])
    expect(list[1]!.average).toBeNull()
    expect(list[2]!.average).toBeCloseTo(list.reduce((s, x) => s + x.score, 0) / 3)
  })
})

describe('sayılar', () => {
  it('biçime göre okur', () => {
    expect(parseNumber('1.234,56', 'tr')).toBe(1234.56)
    expect(parseNumber('$1,234.56', 'en')).toBe(1234.56)
    expect(parseNumber('(12)', 'en')).toBe(-12)
    expect(parseNumber('1,2,3', 'en')).toBeNull()
    expect(parseNumber('', 'tr')).toBeNull()
  })
  it('elle yazımda Türkçe esastır', () => {
    expect(['1.500', '36,97', '36.97', '0.125', '1.234.567,8', 'abc'].map(parseInput)).toEqual([1500, 36.97, 36.97, 0.125, 1234567.8, null])
  })
  it('belirsiz dosya biçimini tahmin etmez', () => {
    expect(inferFormat(['1.234', '56'])).toBe('ambiguous')
    expect(inferFormat(['1.234', '5,6'])).toBe('tr')
    expect(inferFormat(['1,234', '5.65'])).toBe('en')
    expect(inferFormat(['5,65', '5.65'])).toBe('ambiguous')
    expect(inferFormat(['12', '7'])).toBe('en')
  })
})

it('yapıştırılan fiyat listesini iki sayı biçiminde de okur', () => {
  expect([...readPriceList('Kod\tFiyat\nabc\t1.234,50\nXYZ.IS\tXyz AŞ\t₺ 12,5\n\nBOŞ\t–')]).toEqual([['ABC', 1234.5], ['XYZ.IS', 12.5]])
  expect([...readPriceList('ABC 1,234.50\nXYZ 0.125')]).toEqual([['ABC', 1234.5], ['XYZ', 0.125]])
})
