import { expect, test } from 'vitest'
import { budgetMonthOf, budgetView, elapsed, mergeBudget, readBudgetSheets, slices, type BudgetData, type BudgetItem, type BudgetSources, trialMonth } from './budget'
import { instalmentAt } from './loans'
import type { Loan } from './plans'
import type { Sheet } from './xlsx'

const item = (id: string, kind: BudgetItem['kind'], source: BudgetItem['source'] = null, currency: BudgetItem['currency'] = 'TRY'): BudgetItem => ({ id, name: id, kind, source, currency, order: 0, updatedAt: 1 })
const entry = (itemId: string, month: string, amount: number) => ({ id: itemId + month + amount, date: month + '-05', month, itemId, amount, note: '', updatedAt: 1 })
const loan: Loan = { id: 'k', name: 'K', month: '2026-01', principal: 1200, monthlyRate: 0, months: 12, usdTry: null, updatedAt: 1 }
const sources: BudgetSources = {
  items: [item('maas', 'income', null, 'USD'), item('kart', 'expense', 'card'), item('kredi', 'expense', 'loan'), item('nakit', 'expense'), item('yatirim', 'saving')],
  months: [{ month: '2026-03', updatedAt: 1, lines: [{ itemId: 'maas', amount: 100 }, { itemId: 'nakit', amount: 500 }, { itemId: 'yatirim', amount: 1000 }] }],
  entries: [entry('maas', '2026-03', 100), entry('nakit', '2026-03', 600), entry('kart', '2026-03', 999), entry('kart', '2026-04', 50), entry('yatirim', '2026-03', 1000)],
  expenses: [{ month: '2026-03', updatedAt: 1, rows: [{ date: '2026-03-02', text: 'x', amount: 300, category: null, card: null, holder: null, installment: null, kind: 'spend' }, { date: '2026-03-02', text: 'ö', amount: -900, category: null, card: null, holder: null, installment: null, kind: 'payment' }] }],
  loans: [loan], instalment: instalmentAt,
}
const toTl = (v: number, c: string) => c === 'USD' ? v * 40 : v

test('ekstreye bağlı kalemde elle yazılan ikinci kez sayılmaz; birikim gider değildir', () => {
  const v = budgetView(sources, ['2026-03'], toTl)
  expect(Object.fromEntries(v.lines.map(l => [l.item.id, l.actual]))).toEqual({ maas: 4000, kart: 300, kredi: 100, nakit: 600, yatirim: 1000 })
  expect(v.actual).toEqual({ income: 4000, expense: 1000, saving: 1000 })
  expect(v).toMatchObject({ unassigned: 2500, left: 2000, savingPlan: 0.25, savingActual: 0.25, notSpent: 0.75 })
  expect(v.lines.find(l => l.item.id === 'nakit')).toMatchObject({ remaining: -100, share: 1.2 })
  // Ekstresi olmayan ayda elle yazılan geçerlidir.
  expect(budgetView(sources, ['2026-04'], toTl).lines.find(l => l.item.id === 'kart')!.actual).toBe(50)
  expect(budgetView(sources, ['2026-03', '2026-04'], toTl).actual.expense).toBe(1150)
  expect([instalmentAt(loan, '2026-01'), instalmentAt(loan, '2027-01'), instalmentAt(loan, '2027-02'), instalmentAt({ ...loan, closed: '2026-05' }, '2026-06')]).toEqual([0, 100, 0, 0])
})
test('pasta en büyük beş kalemi ve kalanını gösterir', () => {
  const line = (name: string, actual: number) => ({ item: item(name, 'expense'), plan: 0, actual, remaining: 0, share: null })
  const lines = [line('a', 1), line('b', 9), line('c', 8), line('d', 7), line('e', 6), line('f', 5), line('g', 2), line('iade', -4)]
  expect(slices(lines, 'expense').map(s => [s.name, s.value])).toEqual([['b', 9], ['c', 8], ['d', 7], ['e', 6], ['f', 5], ['Diğer', 3]])
  expect(slices(lines.slice(0, 6), 'expense')).toHaveLength(6)
  expect(slices(lines, 'income')).toEqual([])
})
test('geç gelen gelir ve geçen süre', () => {
  expect(budgetMonthOf('2026-12-28', 'income', 25)).toBe('2027-01')
  expect(budgetMonthOf('2026-12-28', 'expense', 25)).toBe('2026-12')
  expect(budgetMonthOf('2026-12-28', 'income', null)).toBe('2026-12')
  expect(elapsed(['2026-04', '2026-05'], '2026-05-15')).toBeCloseTo(45 / 61)
})

const day = (d: string) => Date.parse(d) / 864e5 + 25_569
const heads = (name: string) => [null, null, name, null, ...Array.from({ length: 12 }, (_, i) => day(`2026-${String(i + 1).padStart(2, '0')}-01`)), 'Total']
const plan: Sheet = [
  heads('Income'), [null, null, 'Uydurma Maas', null, 100, 110, 120], [null, null, 'Enter Income Category'], [null, null, 'Total', null, 100, 110, 120],
  [null, null, 'Dolar Kuru', null, 40, 41, 42], [null, null, 'Gerceklesen $', null, 3, null, 5], [null, null, 'Vergi-Kesintiler $', null, 1, 2, 3],
  heads('Expenses'), [null, null, 'Uydurma  Kira ', null, 30, 30, 30, 30], [null, null, 'Total', null, 30, 30, 30, 30],
]
const tracking: Sheet = [
  [null, null, 'Date', 'Type', 'Category', 'Amount', 'Details', 'Balance', 'Effective Date', 'REMARK'],
  [null, null, day('2026-01-30'), 'income', 'Uydurma Maas', 105, null, 0, day('2026-02-01'), 'not'], [null, null, day('2026-02-03'), 'expenses', 'Uydurma Kira', 31, null, 0, day('2026-02-03')],
  [null, null, day('2026-02-04'), 'savings', 'Fon', null, null, 0, day('2026-02-04')], [null, null, day('2026-02-28'), 'income', 'Uydurma Maas', 115, null, 0, day('2026-03-01')],
]
test('Excel bütçesi okunur; yarım kalan ayın kaydı alınmaz, yılın kalan planı alınır, toplam satırları kalem olmaz', () => {
  const r = readBudgetSheets(new Map([['Plan', plan], ['Kayıt', tracking]]), '2026-05-01')
  expect(r.budgetItems.map(i => [i.name, i.kind])).toEqual([['Uydurma Maas', 'income'], ['Uydurma Kira', 'expense']])
  expect(r).toMatchObject({ first: '2026-01', last: '2026-02', skipped: 1, dropped: ['2026-03'] })
  expect(r.budgetEntries.map(e => [e.date, e.month, e.amount, e.note])).toEqual([['2026-01-30', '2026-02', 105, 'not'], ['2026-02-03', '2026-02', 31, '']])
  expect(r.budgetMonths.map(m => m.lines.map(l => l.amount))).toEqual([[100, 30], [110, 30], [120, 30], [30]])
  expect(r.budgetMonths.map(m => [m.received, m.tax])).toEqual([[3, 1], [undefined, 2], [undefined, undefined], [undefined, undefined]])
  expect(() => readBudgetSheets(new Map([['Boş', [['x']]]]), '2026-05-01')).toThrow('bulunamadı')
})
test('yeni dosya eskisinin yerine geçer, elle yazılan ve düzeltilen kalır', () => {
  const file = readBudgetSheets(new Map([['Plan', plan], ['Kayıt', tracking]]), '2026-05-01'), empty: BudgetData = { budgetItems: [], budgetMonths: [], budgetEntries: [] }
  const first = mergeBudget(file, empty)
  expect(first.put.budgetEntries).toHaveLength(2)
  const own = { ...item('benim', 'expense'), updatedAt: 1234 }, mine = { ...entry('benim', '2026-02', 7), updatedAt: 1234 }
  const now: BudgetData = {
    budgetItems: [...first.put.budgetItems, own], budgetMonths: [{ ...first.put.budgetMonths[0]!, updatedAt: 1234 }, first.put.budgetMonths[1]!],
    budgetEntries: [{ ...first.put.budgetEntries[0]!, amount: 1, updatedAt: 1234 }, first.put.budgetEntries[1]!, mine],
  }
  const again = mergeBudget({ budgetItems: file.budgetItems.slice(0, 1), budgetMonths: file.budgetMonths.slice(0, 1), budgetEntries: file.budgetEntries.slice(0, 1) }, now)
  expect(again).toMatchObject({ kept: 2, put: { budgetMonths: [], budgetEntries: [] }, remove: { budgetMonths: ['2026-02'], budgetEntries: ['butce:2'] } })
  // Korunan planın kullandığı kalem silinmez.
  expect(again.remove.budgetItems).toEqual([])
  // Uygulamada aynı adla açılmış kalemle birleşir.
  const twin = mergeBudget(file, { ...empty, budgetItems: [{ ...item('kira', 'expense'), name: 'uydurma kira' }] })
  expect(twin.put.budgetItems).toHaveLength(1); expect(twin.put.budgetEntries[1]!.itemId).toBe('kira')
})

test('ay denemesi: gelir, birikim ve gereken saat', () => {
  expect(trialMonth({ hours: 80, hourly: 100, bonus: 1000, allowance: 500, expense: 6000 })).toEqual({ income: 9500, saving: 3500, rate: 3500 / 9500, needed: 45 })
  expect(trialMonth({ hours: 0, hourly: 0, bonus: 0, allowance: 0, expense: 10 })).toMatchObject({ rate: null, needed: null })
  expect(trialMonth({ hours: 1, hourly: 10, bonus: 100, allowance: 0, expense: 50 }).needed).toBe(0)
})
