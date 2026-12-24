// @vitest-environment node
import 'fake-indexeddb/auto'
import { db } from '../db/db'
import { demoData } from '../db/demo'
import { clearAll, deleteAccount, deleteTransaction, readAll, replaceAll, saveAccount, saveMonth, saveTransaction, type Data } from '../db/repo'
import { joinLink, pending, restoreReplaced, stable, startLink, syncOnce, unlink } from './engine'
import { deriveKeys, newCode, open, parseCode, seal, type Keys } from './keys'
import { MissingError, type Sealed, type Transport } from './transport'

/** Bellekte duran sunucu; gerçek sunucunun kuralı: yalnız en son sürümü görmüş cihaz yazar. */
class FakeServer {
  records = new Map<string, Sealed & { seq: number }>()
  head = 0
  exists = false
  beforePush: (() => Promise<void>) | null = null
  connect = (): Transport => ({
    create: async () => { this.exists = true },
    pull: async since => {
      if (!this.exists) throw new MissingError('yok')
      return { head: this.head, records: [...this.records.values()].filter(r => r.seq > since).sort((a, b) => a.seq - b.seq).slice(0, 7) }
    },
    push: async (since, records) => {
      const hook = this.beforePush; this.beforePush = null; await hook?.()
      if (since !== this.head) return null
      for (const r of records) this.records.set(r.id, { ...r, seq: ++this.head })
      return this.head
    },
    remove: async () => { this.exists = false },
  })
}

/** Tek veritabanında birkaç cihaz: her birinin tabloları saklanıp geri konur. */
const tables = [db.accounts, db.assets, db.transactions, db.months, db.plans, db.loans, db.expenses, db.budgetItems, db.budgetMonths, db.budgetEntries, db.meta, db.sync, db.syncBase, db.replaced]
const shelves = new Map<string, unknown[][]>()
let active = ''
async function use(name: string) {
  if (active) shelves.set(active, await Promise.all(tables.map(t => t.toArray())))
  const rows = shelves.get(name)
  for (const [i, table] of tables.entries()) { await table.clear(); if (rows) await (table as typeof db.meta).bulkAdd(rows[i] as never) }
  active = name
}
const demo = demoData('2026-06')
const comparable = (d: Data) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, (v as object[]).map(x => stable(x)).sort()]))
let server: FakeServer, keys: Keys, code: string
const sync = () => syncOnce(server.connect(), keys)

beforeEach(async () => {
  shelves.clear(); active = ''
  for (const t of tables) await t.clear()
  server = new FakeServer()
  await use('ipad'); await replaceAll(demo)
  await startLink(server.connect)
  code = (await db.sync.get('link'))!.code; keys = await deriveKeys(code)
  await sync()
  await use('iphone'); await joinLink(code, server.connect)
})

it('ikinci cihaz bütün kayıtları alır; sunucuda okunur bir şey yoktur', async () => {
  expect(comparable(await readAll())).toEqual(comparable(demo))
  expect(await pending()).toEqual([])
  expect(JSON.stringify([...server.records.values()])).not.toMatch(/Örnek|ORNA|accounts/)
})
it('ekleme, düzeltme ve silme diğer cihaza geçer', async () => {
  const t = demo.transactions[0]!
  await saveTransaction({ ...t, id: 'yeni', updatedAt: 9 }); await deleteTransaction(demo.transactions.at(-1)!.id)
  await saveMonth({ ...demo.months[0]!, note: 'düzeltildi', updatedAt: 9 })
  await sync(); const phone = comparable(await readAll())
  await use('ipad'); await sync()
  expect(comparable(await readAll())).toEqual(phone)
  expect((await db.months.get(demo.months[0]!.month))!.note).toBe('düzeltildi')
  expect(await pending()).toEqual([])
})
it('iki cihaz farklı kayıt yazınca ikisi de kalır; araya giren yazma kaybolmaz', async () => {
  const t = demo.transactions[0]!
  await saveTransaction({ ...t, id: 'telefon' })
  const other = await deriveKeys(code)
  // Telefon gönderirken başka cihaz da bir kayıt yazar.
  server.beforePush = async () => {
    const id = 'a'.repeat(64)
    server.records.set(id, { id, seq: ++server.head, data: await seal(other, id, JSON.stringify({ format: 1, key: 'transactions:mac', json: JSON.stringify({ ...t, id: 'mac' }) })) })
  }
  await sync()
  await use('ipad'); await saveTransaction({ ...t, id: 'tablet' }); await sync()
  await use('iphone'); await sync()
  expect((await db.transactions.bulkGet(['telefon', 'mac', 'tablet'])).map(x => x?.id)).toEqual(['telefon', 'mac', 'tablet'])
})
it('aynı kayıt iki yerde değişirse sonraki geçerli olur, önceki geri alınabilir', async () => {
  const m = demo.months[0]!
  await saveMonth({ ...m, note: 'telefon', updatedAt: 200 })
  await use('ipad'); await saveMonth({ ...m, note: 'tablet', updatedAt: 100 }); await sync()
  await use('iphone'); await sync()
  expect((await db.months.get(m.month))!.note).toBe('telefon')
  await use('ipad'); await sync()
  expect((await db.months.get(m.month))!.note).toBe('telefon')
  await use('iphone')
  const [old] = await db.replaced.toArray()
  expect(JSON.parse(old!.json)).toMatchObject({ note: 'tablet' })
  await restoreReplaced(old!.id); await sync()
  await use('ipad'); await sync()
  expect((await db.months.get(m.month))!.note).toBe('tablet')
})
it('bir yerde silinip diğerinde düzenlenen kayıt silinmez', async () => {
  const t = demo.transactions[0]!
  await deleteTransaction(t.id); await sync()
  await use('ipad'); await saveTransaction({ ...t, note: 'önemli', updatedAt: 5 }); await sync()
  await use('iphone'); await sync()
  expect((await db.transactions.get(t.id))!.note).toBe('önemli')
})
it.each(['önce silen', 'önce kullanan'])('silinen hesap başka cihazda kullanılıyorsa geri gelir: %s', async first => {
  await saveAccount({ id: 'x', name: 'Boş hesap', assetClass: 'Diğer', tlShare: null, updatedAt: 1 }); await sync()
  await use('ipad'); await sync(); await saveTransaction({ ...demo.transactions[0]!, id: 'x-islem', accountId: 'x' })
  await use('iphone'); await deleteAccount('x')
  const order = first === 'önce silen' ? ['iphone', 'ipad'] : ['ipad', 'iphone']
  for (const device of [...order, ...order]) { await use(device); await sync() }
  for (const device of order) {
    await use(device)
    expect(await db.accounts.get('x')).toBeDefined(); expect(await db.transactions.get('x-islem')).toBeDefined()
    expect(await pending()).toEqual([])
  }
})
it('bu cihazı temizlemek diğerlerinden silmez; yanlış ya da silinmiş kopya kayıtlara dokunmaz', async () => {
  await clearAll()
  await expect(sync()).rejects.toThrow('kesildi')
  await use('ipad'); await sync()
  expect((await readAll()).months).toHaveLength(demo.months.length)
  const count = await db.transactions.count()
  await expect(joinLink(code.slice(0, -1) + (code.endsWith('0') ? '1' : '0'), server.connect)).rejects.toThrow('yanlış')
  server.exists = false
  await expect(joinLink(code, server.connect)).rejects.toThrow('yok')
  await expect(sync()).rejects.toBeInstanceOf(MissingError)
  expect(await db.transactions.count()).toBe(count)
  await unlink(); expect(await db.transactions.count()).toBe(count)
})
it('daha yeni sürümün kaydını yok saymaz, durur', async () => {
  const id = 'b'.repeat(64)
  server.records.set(id, { id, seq: ++server.head, data: await seal(keys, id, JSON.stringify({ format: 2, key: 'x:y', json: null })) })
  const { cursor } = (await db.sync.get('link'))!
  await expect(sync()).rejects.toThrow('güncelle')
  expect((await db.sync.get('link'))!.cursor).toBe(cursor)
})
it('kod okunuşu hataya dayanıklıdır; kayıt başka kimlikle açılmaz', async () => {
  const c = newCode()
  expect(c).toMatch(/^([0-9A-Z]{4}-){6}[0-9A-Z]{4}$/)
  expect(parseCode(' ' + c.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o').replaceAll('1', 'l'))).toEqual(parseCode(c))
  expect((await deriveKeys(c)).vault).not.toBe(keys.vault)
  const sealed = await seal(keys, 'bir', 'metin')
  expect(await open(keys, 'bir', sealed)).toBe('metin')
  await expect(open(keys, 'iki', sealed)).rejects.toThrow()
  await expect(open(await deriveKeys(c), 'bir', sealed)).rejects.toThrow()
})
