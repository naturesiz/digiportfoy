import { describe, expect, it } from 'vitest'
import type { CpiLookup } from './cpi'
import { computeMonths, propertyIds } from './months'
import type { ExpenseMonth } from './plans'
import type { Account, Asset, Month, Transaction } from './types'
import { cardFlow, classHoldings, classShares, DOLLAR, wealthFlow, type FlowRates, type WealthFlow } from './wealthFlow'

const accounts = [['a', 'Fon'], ['b', 'Hisse'], ['ev', 'Mülk']].map(([id, assetClass]) => ({ id, name: id, assetClass, tlShare: 0, updatedAt: 0 })) as Account[]
const row = (accountId: string, open: number | null, contribution: number, close: number, withdrawal = 0) => ({ accountId, open, contribution, withdrawal, transfer: 0, close })
const month = (m: string, rows: Month['rows'], salary: number | null, expenses: number | null, statedReturn: number | null = null): Month => ({ month: m, usdTry: null, prices: [], rows, salary, expenses, statedReturn, note: '', updatedAt: 0 })
const list = [
  month('2025-01', [row('a', 1000, 40, 1100), row('b', 500, 0, 480), row('ev', 9000, 0, 9500)], 100, 60),   // +40 maaştan, kazanç 40
  month('2025-02', [row('a', null, 330, 1380), row('b', null, 0, 400)], 90, 60),                             // +30 maaştan, 300 dışarıdan, kayıp 130
  month('2025-03', [row('a', null, 10, 1500), row('b', null, 0, 420)], 100, 50),                             // 40 dışarıda kaldı, kazanç 130
]
const results = computeMonths(list, propertyIds(accounts))
const value = (f: WealthFlow, key: string) => [...f.sources, ...f.losses].find(i => i.key === key)?.value
const balanced = (f: WealthFlow) => expect(f.losses.reduce((s, i) => s + i.value, 0) + f.close).toBeCloseTo(f.gross, 6)

describe('servet akışı', () => {
  it('kaynaklar, azaltanlar ve portföy denktir; mülk girmez', () => {
    const f = wealthFlow(results, DOLLAR)!
    expect(f.sources).toEqual([{ key: 'start', value: 1500 }, { key: 'salary', value: 290, saved: 120 }, { key: 'extra', value: 300 }, { key: 'gain', value: 170 }])
    expect(f.losses).toEqual([{ key: 'expenses', value: 170 }, { key: 'loss', value: 130 }, { key: 'aside', value: 40 }])
    expect(f).toMatchObject({ close: 1920, gross: 2260, breaks: [], dropped: [], months: 3 }); balanced(f)
    balanced(wealthFlow(results.slice(1, 2), DOLLAR)!)
  })
  it('eski programda yazan getiri değil, kapanışlardan çıkan getiri sayılır', () => {
    const f = wealthFlow(computeMonths([{ ...list[0]!, statedReturn: 35 }, ...list.slice(1)], propertyIds(accounts)), DOLLAR)!
    expect([value(f, 'gap'), f.breaks, f.invest]).toEqual([undefined, [], wealthFlow(results, DOLLAR)!.invest]); balanced(f)
  })
  it('TL görünümde kurun etkisi ayrı kalemdir', () => {
    const ends: Record<string, number> = { '2024-12': 30, '2025-01': 32, '2025-02': 34, '2025-03': 40 }, rates: FlowRates = { end: m => ends[m] ?? null, average: m => ends[m] ? ends[m]! - 1 : null }
    const f = wealthFlow(results, rates)!
    expect([value(f, 'start'), value(f, 'salary'), f.close]).toEqual([45000, 100 * 31 + 90 * 33 + 100 * 39, 1920 * 40])
    expect(value(f, 'fx')).toBeGreaterThan(0); balanced(f)
    expect(wealthFlow(results, { end: () => null, average: () => null })).toBeNull()
  })
  it('enflasyon görünümü son bilinen aya kadar gider ve denk kalır', () => {
    const cpi: Record<string, number> = { '2024-12': 100, '2025-01': 110, '2025-02': 121 }, prices: CpiLookup = m => cpi[m] ? { value: cpi[m]!, estimated: false } : null
    const f = wealthFlow(results, DOLLAR, prices)!
    expect(f).toMatchObject({ last: '2025-02', dropped: ['2025-03'], close: 1780 })
    expect(value(f, 'start')).toBeCloseTo(1500 * 1.21, 6)
    expect(value(f, 'inflation')).toBeCloseTo(1500 * (1.21 - 1.1) + 1580 * (1.1 - 1), 6); balanced(f)
    expect(wealthFlow(results, DOLLAR, m => m === '2024-12' ? null : prices(m))).toBeNull()
  })
  it('sınıflara dağılım kapanışa eşittir', () => {
    expect(classShares(results.at(-1)!, accounts, propertyIds(accounts), 2)).toEqual([{ name: 'Fon', value: 3000 }, { name: 'Hisse', value: 840 }])
  })
  it('sınıftaki ürünlerin maliyeti ve enflasyonla büyütülmüş maliyeti', () => {
    const asset: Asset = { id: 'x', ticker: 'UYD', name: 'Uydurma', assetClass: 'Hisse', currency: 'USD', price: 15, priceFx: 1, priceDate: '2025-03-01', updatedAt: 0 }
    const buy = (id: string, date: string, quantity: number, price: number, accountId = 'b'): Transaction => ({ id, date, type: 'buy', accountId, toAccountId: null, assetId: 'x', quantity, price, fee: 0, currency: 'USD', fx: 1, usdTry: null, note: '', seq: 0, updatedAt: 0 })
    const data = { accounts, assets: [asset], transactions: [buy('1', '2025-01-05', 10, 10), buy('2', '2025-04-05', 10, 12), buy('3', '2025-01-05', 99, 1, 'a')] }
    const prices: CpiLookup = m => m === '2025-01' ? { value: 100, estimated: false } : m === '2025-02' ? { value: 120, estimated: false } : null
    expect(classHoldings('Hisse', data, 'USD', null, prices)).toEqual([{ asset, value: 300, cost: 220, realCost: 240 }])
    expect(classHoldings('Hisse', data, 'USD', null, null)[0]!.realCost).toBeNull()
  })
  it('kart harcaması: iade ayrı, küçük kategoriler birlikte, plan ve ödeme dışarıda', () => {
    const line = (amount: number, category: string | null, kind: 'spend' | 'planned' | 'payment' = 'spend') => ({ date: '2025-01-02', text: 'x', amount, category, card: null, holder: null, installment: null, kind })
    const months: ExpenseMonth[] = [{ month: '2025-01', updatedAt: 0, rows: [line(500, 'A'), line(300, 'B'), line(200, 'C'), line(100, null), line(-60, 'A'), line(999, 'A', 'planned'), line(-999, null, 'payment')] }, { month: '2025-02', updatedAt: 0, rows: [line(5, 'A')] }]
    const rates = { '2025-01': { average: 10, end: 11 } }
    expect(cardFlow(months, ['2025-01'], 'TRY', rates, null, 2)).toEqual({ gross: 1100, refunds: 60, net: 1040, count: 4, months: 1, categories: [{ name: 'A', value: 500 }, { name: 'B', value: 300 }, { name: 'Diğer kategoriler', value: 300 }] })
    expect(cardFlow(months, ['2025-01'], 'USD', rates, null)).toMatchObject({ gross: 110, net: 104 })
    expect(cardFlow(months, ['2025-02'], 'USD', rates, null)).toBeNull(); expect(cardFlow([], ['2025-01'], 'TRY', rates, null)).toBeNull()
  })
})
