import { shiftMonth } from '../engine/months'
import type { BudgetEntry, BudgetItem, BudgetMonth } from '../engine/budget'
import type { ExpenseMonth, Loan, Plan } from '../engine/plans'
import { startRiskPlan } from '../engine/risk'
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
  const plans: Plan[] = [
    { ...startRiskPlan(), updatedAt: now },
    { id: 'goal', yearReturn: 0.08, monthlySaving: 1300, updatedAt: now },
    { id: 'retirement', birth: shiftMonth(last, -12 * 41), retireAt: shiftMonth(last, 12 * 17), endAge: 90, monthlySpend: 1400, homeSpend: 1100, returns: [0.02, 0.035, 0.05], pension: 300, pensionAge: 65, reserve: 0, contribution: null, updatedAt: now },
    { id: 'house', homeValue: 110000, downPayment: 45000, loan: 65000, loanMonths: 120, loanRate: 0.026, rentTl: 30000, rentGrowth: 0.25, fxGrowth: 0.18, homeGrowth: 0.02,
      portfolioReturn: 0.07, contribution: 1400, buffer: 30000, shock: 0.25, pressureLimit: 1200, burdenLimit: 0.4, updatedAt: now },
    { id: 'simulation', volatility: null, inflation: 0.025, paths: 5000, seed: 42, updatedAt: now,
      phases: [{ from: shiftMonth(last, 1), name: 'Bugün', monthly: 1400, growth: 0.01 }, { from: shiftMonth(last, 23), name: 'Kredi bittikten sonra', monthly: 1900, growth: 0.01 }] },
  ]
  const loans: Loan[] = [{ id: 'ornek-kredi', name: 'Örnek kredi', month: shiftMonth(last, -14), principal: 600000, monthlyRate: 0.031, months: 36, usdTry: null, updatedAt: now },
    { id: 'ornek-kredi-2', name: 'Örnek eski kredi', month: shiftMonth(last, -34), principal: 250000, monthlyRate: 0.019, months: 24, usdTry: null, closed: shiftMonth(last, -18), updatedAt: now }]
  const spending: Array<[string, string, number]> = [
    ['Örnek Market', 'Market', 14200], ['Örnek Okul', 'Eğitim', 21000], ['Örnek Akaryakıt', 'Ulaşım', 6400], ['Örnek Lokanta', 'Yeme içme', 8300],
    ['Örnek Elektrik', 'Faturalar', 4100], ['Örnek Giyim', 'Giyim', 5200], ['Örnek Eczane', 'Sağlık', 2300], ['Örnek Tatil', 'Seyahat', 9800],
  ]
  const expenses: ExpenseMonth[] = [...rates.map((_, i) => shiftMonth(first, i)), currentMonth, shiftMonth(currentMonth, 1)].map((month, i) => ({
    month, updatedAt: now,
    rows: month > last ? [{ date: month + '-07', text: 'Örnek Beyaz Eşya', amount: 3500, category: 'Ev', card: null, holder: 'Kart 1', installment: `${i - 13}/6`, kind: 'planned' }] : [
      ...spending.map(([text, category, amount], k) => ({
        date: `${month}-${String(3 + k * 3).padStart(2, '0')}`, text, category, amount: Math.round(amount * (1 + i * 0.02) * (1 + ((i * 7 + k * 5) % 9 - 4) / 20)),
        card: null, holder: k % 3 ? 'Kart 1' : 'Kart 2', installment: null, kind: 'spend' as const,
      })),
      ...i % 4 === 2 ? [{ date: month + '-20', text: 'Örnek Giyim iade', amount: -1200, category: 'Giyim', card: null, holder: 'Kart 1', installment: null, kind: 'spend' as const }] : [],
      { date: month + '-25', text: 'ODEME SUBE KODU', amount: -70000, category: null, card: null, holder: null, installment: null, kind: 'payment' as const },
    ],
  }))
  const items: Array<[string, string, BudgetItem['kind'], BudgetItem['source'], number]> = [
    ['maas', 'Maaş', 'income', null, 205000], ['prim', 'Prim', 'income', null, 0], ['kart', 'Kredi kartı', 'expense', 'card', 74000], ['taksit', 'Kredi taksiti', 'expense', 'loan', 28000],
    ['konut', 'Konut ve aidat', 'expense', null, 32000], ['nakit', 'Nakit', 'expense', null, 9000], ['yatirim', 'Yatırım', 'saving', null, 50000], ['emeklilik', 'Emeklilik', 'saving', null, 12000],
  ]
  const budgetItems: BudgetItem[] = items.map(([id, name, kind, source], order) => ({ id: 'ornek-' + id, name, kind, source, order, currency: 'TRY', updatedAt: now }))
  const all = [...rates.map((_, i) => shiftMonth(first, i)), currentMonth], recent = all.slice(-12)
  const budgetMonths: BudgetMonth[] = recent.map((month, i) => ({ month, updatedAt: now, lines: items.flatMap(([id, , , , amount]) => { const v = id === 'prim' ? i % 4 === 1 ? 40000 : 0 : amount; return v ? [{ itemId: 'ornek-' + id, amount: v }] : [] }) }))
  const budgetEntries: BudgetEntry[] = recent.flatMap((month, i) => items.filter(x => !x[3]).flatMap(([id, , , , amount], k) => {
    const v = id === 'prim' ? i % 4 === 1 ? 40000 : 0 : Math.round(amount * (1 + ((i * 5 + k * 3) % 7 - 3) / 40))
    return v ? [{ id: `ornek-${id}-${month}`, date: `${month}-${String(2 + k * 2).padStart(2, '0')}`, month, itemId: 'ornek-' + id, amount: v, note: '', updatedAt: now }] : []
  }))
  return { accounts, assets, transactions, months, plans, loans, expenses, budgetItems, budgetMonths, budgetEntries }
}
