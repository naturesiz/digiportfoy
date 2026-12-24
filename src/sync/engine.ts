import { z } from 'zod'
import { db, type Link } from '../db/db'
import { budgetEntrySchema, budgetItemSchema, budgetMonthSchema } from '../engine/budget'
import { expenseMonthSchema, loanSchema, planSchema } from '../engine/plans'
import { accountSchema, assetSchema, monthSchema, transactionSchema } from '../engine/types'
import { deriveKeys, newCode, open, recordId, seal, type Keys } from './keys'
import { MissingError, type Sealed, type Transport } from './transport'

/**
 * Cihazdaki kayıtlarla son eşitlenen hâlleri (`syncBase`) karşılaştırır; farkı gönderir.
 * Böylece kaydı hangi ekranın yazdığının ya da sildiğinin önemi kalmaz.
 */
const KINDS = ['accounts', 'assets', 'transactions', 'months', 'plans', 'loans', 'expenses', 'budgetItems', 'budgetMonths', 'budgetEntries', 'settings'] as const
type Kind = (typeof KINDS)[number]
const SCHEMAS = {
  accounts: accountSchema, assets: assetSchema, transactions: transactionSchema, months: monthSchema,
  plans: planSchema, loans: loanSchema, expenses: expenseMonthSchema,
  budgetItems: budgetItemSchema, budgetMonths: budgetMonthSchema, budgetEntries: budgetEntrySchema,
  settings: z.object({ key: z.literal('usdTry'), value: z.number().finite().positive() }),
} satisfies Record<Kind, z.ZodType>
const tables = { accounts: db.accounts, assets: db.assets, transactions: db.transactions, months: db.months, plans: db.plans, loans: db.loans, expenses: db.expenses, budgetItems: db.budgetItems, budgetMonths: db.budgetMonths, budgetEntries: db.budgetEntries, settings: db.meta }
const scope = () => [db.accounts, db.assets, db.transactions, db.months, db.plans, db.loans, db.expenses, db.budgetItems, db.budgetMonths, db.budgetEntries, db.meta, db.sync, db.syncBase, db.replaced]
const FORMAT = 1
const BATCH = 200
/** Sunucu tek istekte 4 MB kabul eder. */
const BATCH_SIZE = 3_000_000

const envelopeSchema = z.object({ format: z.number(), key: z.string(), json: z.string().nullable() })
interface Entry { key: string; json: string | null }

const sorted = (_: string, v: unknown) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v
export const stable = (value: unknown) => JSON.stringify(value, sorted)
const split = (key: string) => { const i = key.indexOf(':'); return [key.slice(0, i) as Kind, key.slice(i + 1)] as const }
const updatedAt = (json: string) => (JSON.parse(json) as { updatedAt?: number }).updatedAt ?? 0

async function readLocal() {
  const local = new Map<string, string>()
  for (const x of await db.accounts.toArray()) local.set('accounts:' + x.id, stable(x))
  for (const x of await db.assets.toArray()) local.set('assets:' + x.id, stable(x))
  for (const x of await db.transactions.toArray()) local.set('transactions:' + x.id, stable(x))
  for (const x of await db.months.toArray()) local.set('months:' + x.month, stable(x))
  for (const x of await db.plans.toArray()) local.set('plans:' + x.id, stable(x))
  for (const x of await db.loans.toArray()) local.set('loans:' + x.id, stable(x))
  for (const x of await db.expenses.toArray()) local.set('expenses:' + x.month, stable(x))
  for (const x of await db.budgetItems.toArray()) local.set('budgetItems:' + x.id, stable(x))
  for (const x of await db.budgetMonths.toArray()) local.set('budgetMonths:' + x.month, stable(x))
  for (const x of await db.budgetEntries.toArray()) local.set('budgetEntries:' + x.id, stable(x))
  const rate = await db.meta.get('usdTry')
  if (rate) local.set('settings:usdTry', stable(rate))
  return local
}
const readBase = async () => new Map((await db.syncBase.toArray()).map(b => [b.key, b.json]))
const parseRecord = (key: string, json: string) => SCHEMAS[split(key)[0]].parse(JSON.parse(json))
async function put(key: string, json: string) {
  await (tables[split(key)[0]] as { put(value: unknown): PromiseLike<unknown> }).put(parseRecord(key, json))
}

/** Gönderilmemiş değişiklikler; silinen kayıt `json: null` olur. Hesap, ürün ve bütçe kalemleri, onları kullanan kayıtlardan önce gelir. */
export async function pending(): Promise<Entry[]> {
  const [local, base] = await db.transaction('r', scope(), async () => [await readLocal(), await readBase()] as const)
  const entries: Entry[] = []
  for (const [key, json] of local) if (base.get(key) !== json) entries.push({ key, json })
  for (const [key, json] of base) if (json !== null && !local.has(key)) entries.push({ key, json: null })
  const order = (e: Entry) => KINDS.indexOf(split(e.key)[0])
  return entries.sort((a, b) => Number(a.json === null) - Number(b.json === null) || (a.json === null ? order(b) - order(a) : order(a) - order(b)))
}

async function decrypt(keys: Keys, record: Sealed): Promise<Entry> {
  let raw: unknown
  try { raw = JSON.parse(await open(keys, record.id, record.data)) } catch { throw new Error('Çevrimiçi kopyadaki bir kayıt açılamadı; bozulmuş olabilir.') }
  const envelope = envelopeSchema.safeParse(raw)
  const update = new Error('Diğer cihaz daha yeni bir sürüm kullanıyor. Önce bu cihazdaki uygulamayı güncelle.')
  if (!envelope.success || envelope.data.format > FORMAT) throw update
  const { key, json } = envelope.data
  if (!KINDS.includes(split(key)[0])) throw update
  if (json === null) return { key, json }
  try { return { key, json: stable(parseRecord(key, json)) } } catch { throw update }
}

async function pullAll(transport: Transport, keys: Keys, since: number) {
  const entries: Entry[] = []
  let cursor = since
  for (;;) {
    const { head, records } = await transport.pull(cursor)
    if (head < cursor) throw new MissingError('Çevrimiçi kopya sıfırlanmış.')
    entries.push(...await Promise.all(records.map(r => decrypt(keys, r))))
    cursor = records.at(-1)?.seq ?? cursor
    if (!records.length || cursor >= head) return { entries, cursor }
  }
}

/** Gelen kayıtları yazar. İşlem içinde çağrılır. */
async function merge(entries: Entry[]) {
  if (!entries.length) return
  const local = await readLocal(), base = await readBase()
  const used = () => {
    const keys = new Set<string>()
    for (const [key, json] of local) {
      const kind = split(key)[0]
      if (kind === 'transactions') {
        const t = JSON.parse(json) as { accountId: string; toAccountId: string | null; assetId: string | null }
        keys.add('accounts:' + t.accountId)
        if (t.toAccountId) keys.add('accounts:' + t.toAccountId)
        if (t.assetId) keys.add('assets:' + t.assetId)
      } else if (kind === 'months') {
        const m = JSON.parse(json) as { rows: Array<{ accountId: string }>; prices: Array<{ assetId: string }> }
        m.rows.forEach(r => keys.add('accounts:' + r.accountId)); m.prices.forEach(p => keys.add('assets:' + p.assetId))
      } else if (kind === 'budgetEntries') keys.add('budgetItems:' + (JSON.parse(json) as { itemId: string }).itemId)
      else if (kind === 'budgetMonths') (JSON.parse(json) as { lines: Array<{ itemId: string }> }).lines.forEach(l => keys.add('budgetItems:' + l.itemId))
    }
    return keys
  }
  const write = async (key: string, json: string) => { await put(key, json); local.set(key, json) }
  const old = new Map(base)

  for (const { key, json } of entries) if (json !== null) {
    const mine = local.get(key) ?? null, before = base.get(key) ?? null
    await db.syncBase.put({ key, json })
    if (mine === json || json === before && mine !== null) continue
    // Burada değişmemiş ya da burada silinip orada düzenlenmiş kayıt: gelen geçerli olur.
    if (mine === before || mine === null) { await write(key, json); continue }
    const mineWins = updatedAt(mine) > updatedAt(json)
    await db.replaced.add({ key, json: mineWins ? json : mine, at: Date.now() })
    if (!mineWins) await write(key, json)
  }
  const needed = used()
  for (const { key, json } of entries) if (json === null) {
    const mine = local.get(key) ?? null, before = base.get(key) ?? null
    await db.syncBase.put({ key, json: null })
    // Orada silinmiş ama burada düzenlenmiş ya da kullanılan kayıt kalır ve yeniden gönderilir.
    if (mine === null || mine !== before || needed.has(key)) continue
    const [kind, id] = split(key)
    await (tables[kind] as { delete(id: string): PromiseLike<void> }).delete(id); local.delete(key)
  }
  // Burada silinen bir hesap ya da ürün, gelen bir kayıtta kullanılıyorsa geri konur.
  for (const key of used()) {
    const json = local.has(key) ? null : old.get(key)
    if (json) await write(key, json)
  }
  await db.meta.put({ key: 'changedAt', value: Date.now() })
}

const current = async (vault: string) => {
  const link = await db.sync.get('link')
  if (link?.vault !== vault) throw new Error('Eşitleme bağlantısı kesildi.')
  return link
}

/** Önce alır, sonra gönderir. Gönderirken başka cihaz araya girerse baştan alır. */
export async function syncOnce(transport: Transport, keys: Keys) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const { cursor } = await current(keys.vault)
    const pulled = await pullAll(transport, keys, cursor)
    await db.transaction('rw', scope(), async () => {
      const link = await current(keys.vault)
      await merge(pulled.entries)
      if (link.cursor !== pulled.cursor) await db.sync.put({ ...link, cursor: pulled.cursor })
    })
    const entries = await pending()
    if (!entries.length) return
    let since = pulled.cursor
    for (let i = 0; i < entries.length;) {
      const batch: Entry[] = [], sealed: Sealed[] = []
      let size = 0
      while (i < entries.length && batch.length < BATCH) {
        const e = entries[i]!, id = await recordId(keys, e.key)
        const data = await seal(keys, id, JSON.stringify({ format: FORMAT, ...e }))
        if (batch.length && size + data.length > BATCH_SIZE) break
        batch.push(e); sealed.push({ id, data }); size += data.length; i++
      }
      const head = await transport.push(since, sealed)
      if (head === null) break
      since = head
      await db.transaction('rw', scope(), async () => {
        const link = await current(keys.vault)
        await db.syncBase.bulkPut(batch)
        await db.sync.put({ ...link, cursor: head })
      })
    }
  }
}

const linkRow = (code: string, vault: string, cursor: number): Link => ({ id: 'link', code, vault, cursor })

/** Bu cihazın kayıtlarından yeni bir çevrimiçi kopya başlatır. */
export async function startLink(connect: (keys: Keys) => Transport) {
  if ((await db.meta.get('demo'))?.value === true) throw new Error('Önce örnek veriyi sil.')
  const code = newCode(), keys = await deriveKeys(code)
  await connect(keys).create()
  await db.transaction('rw', scope(), async () => {
    if (await db.sync.get('link')) throw new Error('Bu cihaz zaten bağlı.')
    await db.syncBase.clear(); await db.sync.put(linkRow(code, keys.vault, 0))
  })
}

/** Var olan kopyaya bağlanır. Kayıtlar eksiksiz indirilip açılmadan bu cihazdakilere dokunulmaz. */
export async function joinLink(input: string, connect: (keys: Keys) => Transport) {
  const keys = await deriveKeys(input)
  const pulled = await pullAll(connect(keys), keys, 0)
  await db.transaction('rw', scope(), async () => {
    const theme = await db.meta.get('theme')
    for (const table of scope()) await table.clear()
    if (theme) await db.meta.put(theme)
    await merge(pulled.entries)
    await db.sync.put(linkRow(input.toUpperCase().trim(), keys.vault, pulled.cursor))
  })
}

/** Bağlantıyı keser; kayıtlar cihazda kalır. */
export const unlink = () => db.transaction('rw', db.sync, db.syncBase, async () => { await db.sync.clear(); await db.syncBase.clear() })

/** Çakışmada geride kalan hâli yeniden geçerli yapar. */
export const restoreReplaced = (id: number) => db.transaction('rw', scope(), async () => {
  const old = await db.replaced.get(id)
  if (!old) return
  const value = JSON.parse(old.json) as object
  await put(old.key, JSON.stringify('updatedAt' in value ? { ...value, updatedAt: Date.now() } : value))
  await db.replaced.delete(id)
  await db.meta.put({ key: 'changedAt', value: Date.now() })
})
