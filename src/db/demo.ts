import { shiftMonth } from '../engine/months'
import type { Data } from './repo'
import type { Asset, Transaction, TxType } from '../engine/types'

/** Tamamı uydurma veri. Gerçek kişilere, tutarlara ya da güncel fiyatlara dayanmaz. */
export function demoData(currentMonth: string): Data {
  const now = Date.now()
  const last = shiftMonth(currentMonth, -1), first = shiftMonth(last, -17)
  const accounts = [
    { id: 'ornek-banka', name: 'Örnek Banka', assetClass: 'Nakit', tlShare: 0.6, updatedAt: now },
    { id: 'ornek-kurum', name: 'Örnek Aracı Kurum', assetClass: 'ABD hissesi', tlShare: 0.1, updatedAt: now },
    { id: 'ornek-altin', name: 'Örnek Altın', assetClass: 'Emtia', tlShare: 0, updatedAt: now },
    { id: 'ornek-ev', name: 'Örnek Ev', assetClass: 'Mülk', tlShare: 1, updatedAt: now },
  ]
  const asset = (id: string, name: string, assetClass: string, currency: string, price: number, priceFx: number): Asset =>
    ({ id, ticker: id, name, assetClass, currency, price, priceFx, priceDate: last + '-28', updatedAt: now })
  const assets = [
    asset('ORNA', 'Örnek Teknoloji', 'ABD hissesi', 'USD', 84, 1), asset('ORNB', 'Örnek Sanayi', 'BIST', 'TRY', 212, 40.8),
    asset('ORNF', 'Örnek Dünya Fonu', 'Fon', 'USD', 118, 1), asset('ORNG', 'Örnek Altın Fonu', 'Emtia', 'USD', 61, 1),
  ]
  let seq = 0
  const tx = (offset: number, type: TxType, assetId: string | null, quantity: number, price: number, currency = 'USD', fx = 1, extra: Partial<Transaction> = {}): Transaction => ({
    id: 'ornek-' + ++seq, date: shiftMonth(first, offset) + '-12', type, accountId: assetId ? 'ornek-kurum' : 'ornek-banka', toAccountId: null,
    assetId, quantity, price, fee: assetId && type !== 'income' ? 2 : 0, currency, fx, usdTry: currency === 'TRY' ? fx : 34 + offset * 0.4, note: '', seq, updatedAt: now, ...extra,
  })
  const transactions = [
    tx(0, 'buy', 'ORNA', 120, 52), tx(1, 'buy', 'ORNF', 150, 101), tx(3, 'buy', 'ORNB', 900, 190, 'TRY', 35.2),
    tx(6, 'buy', 'ORNA', 60, 61), tx(9, 'sell', 'ORNA', 50, 77), tx(10, 'buy', 'ORNG', 110, 66),
    tx(13, 'income', 'ORNF', 180, 1), tx(16, 'transfer', null, 2000, 1, 'USD', 1, { toAccountId: 'ornek-kurum' }),
    tx(17, 'deposit', null, 1500, 1),
  ]
  const rates = [1.2, -0.8, 2.1, 0.6, -2.4, 1.7, 0.9, 3.1, -1.1, 0.4, 1.9, -3.2, 2.6, 1.3, -0.5, 1.1, 2.2, 0.8]
  let bank = 18000, broker = 34000, gold = 8000
  const months = rates.map((rate, i) => {
    const contribution = i % 5 === 4 ? 900 : 1500, transfer = i % 4 === 0 ? 2000 : 0
    const open = i === 0 ? { bank, broker, gold } : null
    bank = Math.round((bank + contribution - transfer) * 1.002)
    broker = Math.round((broker + transfer) * (1 + rate / 100))
    gold = Math.round(gold * (1 + rates[(i + 5) % rates.length]! / 100))
    return {
      month: shiftMonth(first, i), usdTry: 34 + i * 0.4,
      prices: assets.map((a, k) => {
        // Örnek fiyatlar son değere doğru düzgün ilerler, aylık küçük dalgalanmalarla.
        const start = [50, 185, 100, 67][k]!
        const drift = start + (a.price! - start) * i / (rates.length - 1)
        const fx = a.currency === 'TRY' ? 34 + i * 0.4 : 1
        return { assetId: a.id, price: Math.round(drift * (i === rates.length - 1 ? 1 : 1 + rate / 100) * 100) / 100, fx }
      }),
      salary: 5200, expenses: 5200 - contribution, statedReturn: null, note: '', updatedAt: now,
      rows: [
        { accountId: 'ornek-banka', open: open?.bank ?? null, contribution, withdrawal: 0, transfer: 0 - transfer, close: bank },
        { accountId: 'ornek-kurum', open: open?.broker ?? null, contribution: 0, withdrawal: 0, transfer, close: broker },
        { accountId: 'ornek-altin', open: open?.gold ?? null, contribution: 0, withdrawal: 0, transfer: 0, close: gold },
        { accountId: 'ornek-ev', open: open ? 120000 : null, contribution: 0, withdrawal: 0, transfer: 0, close: 120000 },
      ],
    }
  })
  return { accounts, assets, transactions, months }
}
