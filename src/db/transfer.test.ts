// @vitest-environment node
import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { createBackup, openBackup } from './backup'
import { db, PortfolioDB } from './db'
import { demoData } from './demo'
import { applyTransfer, clearAll, readAll, saveAccount, saveMonth, saveTransaction } from './repo'
import { computeMonths, propertyIds } from '../engine/months'
import { startRiskPlan } from '../engine/risk'
import { readTransfer } from '../engine/transfer'
import type { Month, Transaction } from '../engine/types'

const stamp = (day: string) => Date.parse(day + 'T00:00:00Z')
/** Uydurma aktarım: iki hesap, bir ürün, verilen adetlerle alışlar ve verilen aylar. */
function file(day: string, quantities: number[], months: string[]) {
  const updatedAt = stamp(day)
  const account = (id: string, assetClass: string) => ({ id: 'numbers:hesap:' + id, name: 'Hesap ' + id, assetClass, tlShare: 0, updatedAt })
  return {
    app: 'portfoy-aktarim', format: 1, date: day,
    accounts: [account('a', 'ETF'), account('ev', 'Mülk')],
    assets: [{ id: 'numbers:urun:x', ticker: 'X', name: 'X', assetClass: 'ETF', currency: 'USD', price: 10, priceFx: 1, priceDate: day, updatedAt }],
    transactions: quantities.map((quantity, i): Transaction => ({ id: 'numbers:islem:' + quantity, date: '2026-01-05', type: 'buy', accountId: 'numbers:hesap:a', toAccountId: null, assetId: 'numbers:urun:x', quantity, price: 9, fee: 0, currency: 'USD', fx: 1, usdTry: 40, note: '', seq: i, updatedAt })),
    months: months.map((month, i): Month => ({ month, usdTry: 40, prices: [], salary: null, expenses: null, statedReturn: null, note: '', updatedAt, rows: [
      { accountId: 'numbers:hesap:a', open: i ? null : 100, contribution: 0, withdrawal: 0, transfer: 0, close: 110 },
      ...i ? [{ accountId: 'numbers:hesap:ev', open: 500, contribution: 0, withdrawal: 0, transfer: 0, close: 500 }] : [],
    ] })),
    plans: [{ ...startRiskPlan(), updatedAt }], loans: [],
  }
}
const load = (f: ReturnType<typeof file>) => applyTransfer(readTransfer(JSON.stringify(f)))

beforeEach(() => clearAll())

it('aynı aktarım iki kez yüklenince kayıt çoğalmaz', async () => {
  const f = file('2026-03-10', [1, 2], ['2026-01', '2026-02'])
  await load(f); const once = await readAll()
  await load(f)
  expect(await readAll()).toEqual(once)
  expect(once.transactions).toHaveLength(2)
})
it('yeni aktarım eskisinin yerine geçer, elle yazılanlar ve düzeltilenler kalır', async () => {
  await load(file('2026-03-10', [1, 2], ['2026-01', '2026-02']))
  const old = await readAll()
  const mine: Transaction = { ...old.transactions[0]!, id: 'benim', quantity: 7, updatedAt: 1_770_000_000_123 }
  await saveTransaction(mine)
  const fixed = { ...old.months[1]!, note: 'düzelttim', updatedAt: 1_770_000_000_456 }
  await saveMonth(fixed)
  await saveMonth({ ...fixed, month: '2026-04', note: 'benim ayım' })
  const kept = await load(file('2026-05-10', [2, 3], ['2026-01', '2026-02', '2026-03']))
  const now = await readAll()
  expect(now.transactions.map(t => t.quantity).sort()).toEqual([2, 3, 7])
  expect(now.months.map(m => [m.month, m.note])).toEqual([['2026-01', ''], ['2026-02', 'düzelttim'], ['2026-03', ''], ['2026-04', 'benim ayım']])
  expect(kept.months).toBe(1)
})
it('elle yazılan kaydın kullandığı hesap, yeni dosyada olmasa da silinmez', async () => {
  await load(file('2026-03-10', [1], ['2026-01']))
  await saveTransaction({ ...(await readAll()).transactions[0]!, id: 'benim', updatedAt: 1_770_000_000_123 })
  await saveAccount({ id: 'kasa', name: 'Kasa', assetClass: 'Nakit', tlShare: null, updatedAt: 1_770_000_000_123 })
  const next = file('2026-05-10', [], [])
  await load({ ...next, accounts: [], assets: [] })
  const now = await readAll()
  expect(now.accounts.map(a => a.id).sort()).toEqual(['kasa', 'numbers:hesap:a'])
  expect(now.assets).toHaveLength(1)
  expect(now.transactions.map(t => t.id)).toEqual(['benim'])
})
it('bozuk ya da başka dosyayı reddeder', () => {
  const f = file('2026-03-10', [1], ['2026-01'])
  expect(() => readTransfer('{')).toThrow('okunamadı')
  expect(() => readTransfer('{}')).toThrow('aktarım dosyası değil')
  expect(() => readTransfer(JSON.stringify({ ...f, accounts: [] }))).toThrow('uyuşmuyor')
  expect(() => readTransfer(JSON.stringify({ ...f, transactions: [{ ...f.transactions[0]!, updatedAt: 5 }] }))).toThrow('uyuşmuyor')
})
it('sonradan eklenen mülk kâr sayılmaz', async () => {
  const f = file('2026-03-10', [], ['2026-01', '2026-02'])
  const last = computeMonths(f.months, propertyIds(f.accounts)).at(-1)!
  expect(last.property).toBe(500)
  expect(last.rows.find(r => r.accountId === 'numbers:hesap:ev')!.result).toBe(0)
  expect(last.result).toBe(0)
})

it('sürüm 1 veritabanındaki kayıtlar ve eşitleme bağı yeni sürümde yerinde durur', async () => {
  const demo = demoData('2026-06'), name = 'eski-surum'
  const old = new Dexie(name)
  old.version(1).stores({ accounts: 'id', assets: 'id', transactions: 'id, date, assetId, accountId', months: 'month', meta: 'key', sync: 'id', syncBase: 'key', replaced: '++id' })
  await old.table('accounts').bulkAdd(demo.accounts); await old.table('months').bulkAdd(demo.months); await old.table('transactions').bulkAdd(demo.transactions)
  await old.table('sync').add({ id: 'link', code: 'K', vault: 'v', cursor: 9 }); await old.table('syncBase').add({ key: 'accounts:x', json: '{}' })
  old.close()
  const now = new PortfolioDB(name)
  expect(await now.accounts.toArray()).toEqual(demo.accounts.toSorted((a, b) => a.id < b.id ? -1 : 1))
  expect(await now.months.count()).toBe(demo.months.length)
  expect(await now.transactions.count()).toBe(demo.transactions.length)
  expect((await now.sync.get('link'))?.cursor).toBe(9)
  expect(await now.syncBase.count()).toBe(1)
  expect(await now.plans.count() + await now.loans.count() + await now.expenses.count()).toBe(0)
  now.close()
})
it('yeni kayıt türleri olmayan eski yedek açılır', async () => {
  const { plans: _p, loans: _l, expenses: _e, ...old } = demoData('2026-06')
  const { data } = await openBackup(await createBackup(old as never, 'uzun-bir-parola'), 'uzun-bir-parola')
  expect(data).toEqual({ ...old, plans: [], loans: [], expenses: [] })
})
afterAll(() => db.close())
