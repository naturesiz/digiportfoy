// @vitest-environment node
import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { createBackup, openBackup } from './backup'
import { db, PortfolioDB } from './db'
import { demoData } from './demo'
import { applyBudget, applyTransfer, clearAll, readAll, saveAccount, saveExpenses, saveMonth, saveTransaction, undoLastLoad } from './repo'
import { computeMonths, propertyIds } from '../engine/months'
import { startRiskPlan } from '../engine/risk'
import { compareTransfer, readTransfer } from '../engine/transfer'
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
it('aktarımdaki bütçe, Bütçe sayfasından açılan dosyayla çoğalmaz; elle düzeltilen kayıt kalır', async () => {
  const budget = (day: string, amount: number) => {
    const updatedAt = stamp(day)
    return {
      budgetItems: [{ id: 'butce:gider:uydurma', kind: 'expense' as const, name: 'Uydurma', currency: 'TRY' as const, source: null, order: 1, updatedAt }],
      budgetMonths: [{ month: '2026-01', lines: [{ itemId: 'butce:gider:uydurma', amount: 90 }], updatedAt }],
      budgetEntries: [1, 2].map(n => ({ id: `butce:kayit:${n}`, date: '2026-01-05', month: '2026-01', itemId: 'butce:gider:uydurma', amount: amount * n, note: '', updatedAt })),
    }
  }
  const transfer = (day: string, amount: number) => applyTransfer(readTransfer(JSON.stringify({ ...file(day, [1], ['2026-01']), budget: budget(day, amount) })))
  await applyBudget(budget('2026-03-09', 10))
  await transfer('2026-03-10', 10)
  const once = await readAll()
  expect([once.budgetItems.length, once.budgetMonths.length, once.budgetEntries.map(e => e.amount)]).toEqual([1, 1, [10, 20]])
  await applyBudget(budget('2026-03-10', 10))
  expect(await readAll()).toEqual(once)
  await db.budgetEntries.put({ ...once.budgetEntries[0]!, amount: 77, updatedAt: 1_770_000_000_123 })
  await transfer('2026-05-10', 30)
  expect((await readAll()).budgetEntries.map(e => e.amount)).toEqual([77, 60])
  // Bütçesi olmayan aktarım eldeki bütçeye dokunmaz.
  await load(file('2026-06-10', [1], ['2026-01']))
  expect((await readAll()).budgetEntries).toHaveLength(2)
})
it('son yükleme geri alınır; sonradan yazılan kayıt ve kullandığı hesap kalır', async () => {
  await load(file('2026-03-10', [1, 2], ['2026-01', '2026-02']))
  const before = await readAll()
  const next = file('2099-05-10', [3], ['2026-01', '2026-02', '2026-03'])
  await load({ ...next, accounts: [...next.accounts, { ...next.accounts[0]!, id: 'numbers:hesap:yeni', name: 'Yeni' }], loans: [] })
  const mine: Transaction = { ...before.transactions[0]!, id: 'benim', accountId: 'numbers:hesap:yeni', quantity: 7, updatedAt: Date.now() + 5 }
  await saveTransaction(mine)
  await undoLastLoad()
  const now = await readAll()
  expect(now.months).toEqual(before.months)
  expect(now.transactions).toEqual([mine, ...before.transactions])
  expect(now.accounts.map(a => a.name).sort()).toEqual(['Hesap a', 'Hesap ev', 'Yeni'])
  await expect(undoLastLoad()).rejects.toThrow('Geri alınacak')
})
it('elle düzeltilen ay, istenirse dosyadaki hâline döner', async () => {
  await load(file('2026-03-10', [1], ['2026-01', '2026-02']))
  for (const month of (await readAll()).months) await saveMonth({ ...month, note: 'düzelttim', updatedAt: 1_770_000_000_456 })
  const next = readTransfer(JSON.stringify(file('2026-05-10', [1], ['2026-01', '2026-02'])))
  await applyTransfer(next, new Set(['2026-02', '2030-01']))
  expect((await readAll()).months.map(m => m.note)).toEqual(['düzelttim', ''])
})
it('krediler kendi kimliğiyle eşleşir; aynı ay başlayan iki kredi karışmaz', async () => {
  const loan = (day: string, id: string) => ({ id: 'numbers:kredi:' + id, name: id, month: '2025-01', principal: 1000, monthlyRate: 0.02, months: 12, usdTry: 35, closed: null, updatedAt: stamp(day) })
  const loans = (day: string, ids: string[]) => applyTransfer(readTransfer(JSON.stringify({ ...file(day, [1], ['2026-01']), loans: ids.map(id => loan(day, id)) })))
  await loans('2026-03-10', ['a', 'b'])
  expect((await readAll()).loans).toHaveLength(2)
  await loans('2026-05-10', ['b'])
  expect((await readAll()).loans.map(l => l.name)).toEqual(['b'])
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
it('hem uygulamaya hem dosyaya yazılan alış bir kez sayılır', async () => {
  await load(file('2026-03-10', [1], ['2026-01']))
  const old = (await readAll()).transactions[0]!, mine = { ...old, updatedAt: 1_770_000_000_123 }
  await saveTransaction({ ...mine, id: 'ayni', quantity: 2 })
  // Yeni ürün uygulamada başka kimlikle açılmış.
  await saveTransaction({ ...mine, id: 'yeni', assetId: 'benim-y', quantity: 5 }, { id: 'benim-y', ticker: 'Y', name: 'Y', assetClass: 'ETF', currency: 'USD', price: 1, priceFx: 1, priceDate: null, updatedAt: 1_770_000_000_123 })
  const next = file('2026-05-10', [1, 2, 2, 5], ['2026-01'])
  next.transactions = next.transactions.map((t, i) => ({ ...t, id: 'numbers:islem:s' + i, assetId: i === 3 ? 'numbers:urun:y' : t.assetId }))
  next.assets.push({ ...next.assets[0]!, id: 'numbers:urun:y', ticker: 'y' })
  expect((await load(next)).transactions).toBe(2)
  const now = await readAll()
  expect(now.transactions.map(t => t.quantity).sort()).toEqual([1, 2, 2, 5])
  expect(now.assets.map(a => a.id).sort()).toEqual(['benim-y', 'numbers:urun:x'])
})
it('dosya ile uygulama arasındaki farkları gösterir', async () => {
  const f = file('2026-03-10', [1, 2], ['2026-01', '2026-02'])
  await load(f)
  const same = readTransfer(JSON.stringify(f))
  expect(compareTransfer(same, await readAll())).toEqual({ months: [], quantities: [] })
  const month = (await readAll()).months[1]!
  await saveMonth({ ...month, rows: month.rows.map(r => r.accountId === 'numbers:hesap:a' ? { ...r, close: 130 } : r), updatedAt: 1_770_000_000_456 })
  const diff = compareTransfer(readTransfer(JSON.stringify(file('2026-05-10', [1, 5], ['2026-01', '2026-02']))), await readAll())
  expect(diff.months).toEqual([{ month: '2026-02', kept: true, close: { name: 'Ay sonu', now: 130, file: 110 }, contribution: { name: 'Net katkı', now: 0, file: 0 }, result: { name: 'Getiri', now: 20, file: 0 } }])
  expect(diff.quantities).toEqual([{ name: 'X', now: 3, file: 6 }])
})
it('kart dökümü ve düzeltme notları dosyayla gelir; elle yüklenen ay kalır', async () => {
  const f = file('2026-03-10', [], ['2026-01']), row = { date: '2026-01-05', text: 'Market', amount: 10, category: null, card: null, holder: null, installment: null, kind: 'spend' as const }
  const expenses = ['2026-01', '2026-02'].map(month => ({ month, rows: [row], updatedAt: f.accounts[0]!.updatedAt }))
  await saveExpenses([{ month: '2026-01', rows: [{ ...row, amount: 99 }], updatedAt: 1_770_000_000_123 }])
  const read = readTransfer(JSON.stringify({ ...f, expenses, notes: ['Fiyat düzeltildi'] }))
  expect(read.notes).toEqual(['Fiyat düzeltildi'])
  expect((await applyTransfer(read)).expenses).toBe(1)
  expect((await readAll()).expenses.map(m => m.rows[0]!.amount)).toEqual([99, 10])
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

it('sürüm 2 veritabanındaki plan, kredi ve harcamalar bütçe tabloları eklenince yerinde durur', async () => {
  const demo = demoData('2026-06'), name = 'onceki-surum', old = new Dexie(name)
  old.version(1).stores({ accounts: 'id', assets: 'id', transactions: 'id, date, assetId, accountId', months: 'month', meta: 'key', sync: 'id', syncBase: 'key', replaced: '++id' })
  old.version(2).stores({ plans: 'id', loans: 'id', expenses: 'month' })
  for (const t of ['accounts', 'months', 'transactions', 'plans', 'loans', 'expenses'] as const) await old.table(t).bulkAdd(demo[t] as object[])
  await old.table('sync').add({ id: 'link', code: 'K', vault: 'v', cursor: 9 })
  old.close()
  const now = new PortfolioDB(name), sorted = <T extends object>(rows: T[]) => rows.map(r => JSON.stringify(r)).sort()
  for (const t of ['accounts', 'months', 'transactions', 'plans', 'loans', 'expenses'] as const) expect(sorted(await now.table(t).toArray() as object[])).toEqual(sorted(demo[t] as object[]))
  expect((await now.sync.get('link'))?.cursor).toBe(9)
  expect(await now.budgetItems.count() + await now.budgetEntries.count()).toBe(0)
  now.close()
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
  const { plans: _p, loans: _l, expenses: _e, budgetItems: _i, budgetMonths: _m, budgetEntries: _b, ...old } = demoData('2026-06')
  const { data } = await openBackup(await createBackup(old as never, 'uzun-bir-parola'), 'uzun-bir-parola')
  expect(data).toEqual({ ...old, plans: [], loans: [], expenses: [], budgetItems: [], budgetMonths: [], budgetEntries: [] })
})
afterAll(() => db.close())
it('sektör dosyadan tamamlanır, uygulamada yazılan kalır', async () => {
  const withSector = (day: string, sector: string) => { const f = file(day, [1], ['2026-01']); return { ...f, assets: f.assets.map(a => ({ ...a, sector })) } }
  await load(file('2026-03-10', [1], ['2026-01']))
  // Fiyatı elle yazılmış ürün: yalnız boş sektörü dolar.
  await db.assets.update('numbers:urun:x', { price: 77, updatedAt: 1_770_000_000_123 })
  await load(withSector('2026-04-10', 'Fon'))
  expect(await db.assets.get('numbers:urun:x')).toMatchObject({ price: 77, sector: 'Fon', updatedAt: 1_770_000_000_123 })
  await db.assets.update('numbers:urun:x', { sector: 'Enerji' })
  await load(withSector('2026-05-10', 'Fon'))
  expect((await db.assets.get('numbers:urun:x'))!.sector).toBe('Enerji')
  await clearAll(); await load(withSector('2026-03-10', 'Fon')); await db.assets.update('numbers:urun:x', { sector: 'Enerji' })
  await load(withSector('2026-05-10', 'Fon'))
  expect(await db.assets.get('numbers:urun:x')).toMatchObject({ price: 10, sector: 'Enerji', updatedAt: stamp('2026-05-10') })
})
