import { z } from 'zod'
import { budgetEntrySchema, budgetItemSchema, budgetMonthSchema, isImportedBudget } from './budget'
import { computeMonths, propertyIds } from './months'
import { expenseMonthSchema, loanSchema, planSchema, type ExpenseMonth, type Loan, type Plan } from './plans'
import { computePositions } from './positions'
import { accountSchema, assetSchema, isoDate, monthSchema, transactionSchema, type Account, type Asset, type Month, type Transaction } from './types'

/**
 * Numbers dosyalarından hazırlanan toplu aktarım. Yeni dosya eskisinin yerine geçer: bütün kayıtların kimliği
 * `numbers:` ile başlar ve `updatedAt` dosya gününün gece yarısıdır. Elle yazılan ya da düzeltilen kayıt bu damgayı
 * taşımaz; ona dokunulmaz.
 */
const PREFIX = 'numbers:'
const DAY = 86_400_000

const fileSchema = z.object({
  app: z.literal('portfoy-aktarim'), format: z.literal(1), date: isoDate,
  accounts: z.array(accountSchema), assets: z.array(assetSchema), transactions: z.array(transactionSchema), months: z.array(monthSchema),
  plans: z.array(planSchema), loans: z.array(loanSchema), expenses: z.array(expenseMonthSchema).default([]),
  /** Bütçe dosyasının Bütçe sayfasından açılmasıyla aynı kayıtlar; kimlikleri de aynıdır, iki yoldan gelen çoğalmaz. Yoksa eldeki bütçeye dokunulmaz. */
  budget: z.object({ budgetItems: z.array(budgetItemSchema), budgetMonths: z.array(budgetMonthSchema), budgetEntries: z.array(budgetEntrySchema) }).optional(),
  /** Dosya hazırlanırken düzeltilen değerler; yüklemeden önce gösterilir. */
  notes: z.array(z.string().min(1).max(300)).max(50).default([]),
})
export type TransferFile = z.infer<typeof fileSchema>
export interface TransferData { accounts: Account[]; assets: Asset[]; transactions: Transaction[]; months: Month[]; plans: Plan[]; loans: Loan[]; expenses: ExpenseMonth[] }
const TABLES = ['accounts', 'assets', 'transactions', 'months', 'plans', 'loans', 'expenses'] as const
type Table = (typeof TABLES)[number]
type Row = { updatedAt: number; id?: string; month?: string }

export interface TransferPlan {
  put: TransferData
  /** Eski aktarımdan kalıp yeni dosyada olmayan kayıtların anahtarları. */
  remove: Record<Table, string[]>
  /** Elle yazıldığı ya da düzeltildiği için olduğu gibi bırakılanlar. */
  kept: Record<Table, number>
}

const keyOf = (r: Row) => r.id ?? r.month!
/** Aktarımla gelmiş ve sonradan değiştirilmemiş kayıt. */
const imported = (table: Table, r: Row) => r.updatedAt > 0 && r.updatedAt % DAY === 0 && (table === 'months' || table === 'plans' || table === 'expenses' || r.id!.startsWith(PREFIX))

export function readTransfer(text: string): TransferFile {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new Error('Dosya okunamadı.') }
  const parsed = fileSchema.safeParse(raw)
  if (!parsed.success) throw new Error('Bu bir Numbers aktarım dosyası değil ya da dosya bozulmuş.')
  const file = parsed.data, stamp = Date.parse(file.date + 'T00:00:00Z')
  const accounts = new Set(file.accounts.map(a => a.id)), assets = new Set(file.assets.map(a => a.id))
  const sound = TABLES.every(t => {
    const rows: Row[] = file[t]
    return new Set(rows.map(keyOf)).size === rows.length && rows.every(r => r.updatedAt === stamp && imported(t, r))
  }) && file.transactions.every(t => accounts.has(t.accountId) && (!t.toAccountId || accounts.has(t.toAccountId)) && (!t.assetId || assets.has(t.assetId)))
    && file.months.every(m => m.rows.every(r => accounts.has(r.accountId)) && m.prices.every(p => assets.has(p.assetId)))
  const b = file.budget, items = new Set(b?.budgetItems.map(i => i.id)), unique = (keys: string[]) => new Set(keys).size === keys.length
  const budgetSound = !b || unique(b.budgetItems.map(i => i.id)) && unique(b.budgetMonths.map(m => m.month)) && unique(b.budgetEntries.map(e => e.id))
    && [...b.budgetItems, ...b.budgetEntries, ...b.budgetMonths].every(r => r.updatedAt === stamp && isImportedBudget(r))
    && b.budgetEntries.every(e => items.has(e.itemId)) && b.budgetMonths.every(m => m.lines.every(l => items.has(l.itemId)))
  if (!sound || !budgetSound) throw new Error('Aktarım dosyasındaki kayıtlar birbiriyle uyuşmuyor.')
  return file
}

const empty = <T>(value: () => T) => Object.fromEntries(TABLES.map(t => [t, value()])) as Record<Table, T>
const plainName = (s: string) => s.trim().toLocaleLowerCase('tr-TR')
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-4 * Math.max(Math.abs(a), Math.abs(b))

/**
 * Aynı alım satım hem uygulamaya hem Numbers'a yazılmış olabilir. Elle eklenen hesap ve ürün adından, işlem de gününden,
 * türünden, adedinden ve fiyatından tanınır; dosyadaki eşi ikinci kez yazılmaz.
 */
function withoutTwins(file: TransferFile, existing: TransferData) {
  const same = new Map<string, string>()
  const own = <T extends Account | Asset>(table: 'accounts' | 'assets', mine: T[], theirs: T[], name: (x: T) => string) => {
    const known = new Map(mine.filter(x => !x.id.startsWith(PREFIX)).map(x => [plainName(name(x)), x.id]))
    for (const x of theirs) { const id = known.get(plainName(name(x))); if (id) same.set(table + x.id, id) }
    return theirs.filter(x => !same.has(table + x.id))
  }
  const accounts = own('accounts', existing.accounts, file.accounts, a => a.name), assets = own('assets', existing.assets, file.assets, a => a.ticker)
  const account = (id: string) => same.get('accounts' + id) ?? id, asset = (id: string) => same.get('assets' + id) ?? id
  const mine = existing.transactions.filter(t => !t.id.startsWith(PREFIX))
  let twins = 0
  const transactions = file.transactions.flatMap(raw => {
    const t = { ...raw, accountId: account(raw.accountId), toAccountId: raw.toAccountId && account(raw.toAccountId), assetId: raw.assetId && asset(raw.assetId) }
    const at = mine.findIndex(m => m.date === t.date && m.type === t.type && m.assetId === t.assetId && m.currency === t.currency && near(m.quantity, t.quantity) && near(m.price, t.price))
    if (at < 0) return [t]
    mine.splice(at, 1); twins++
    return []
  })
  const months = file.months.map(m => ({ ...m, rows: m.rows.map(r => ({ ...r, accountId: account(r.accountId) })), prices: m.prices.map(p => ({ ...p, assetId: asset(p.assetId) })) }))
  return { data: { ...file, accounts, assets, transactions, months }, twins }
}

/** `take`: elle düzeltilmiş olsa da dosyadaki hâli alınacak aylar. */
export function planTransfer(file: TransferFile, existing: TransferData, take: ReadonlySet<string> = new Set()): TransferPlan {
  const put = empty<Row[]>(() => []), remove = empty<string[]>(() => []), kept = empty(() => 0), left = empty<Row[]>(() => [])
  const { data, twins } = withoutTwins(file, existing)
  for (const t of TABLES) {
    const incoming = new Map((data[t] as Row[]).map(r => [keyOf(r), r]))
    for (const r of existing[t] as Row[]) {
      const key = keyOf(r), fresh = incoming.get(key)
      if (!imported(t, r) && !(t === 'months' && take.has(key) && fresh)) { if (incoming.delete(key)) kept[t]++; left[t].push(r) }
      else if (!fresh) remove[t].push(key)
    }
    put[t] = [...incoming.values()]
  }
  kept.transactions += twins
  // Sektörde uygulamada yazılı olan kalır; boşsa dosyadan tamamlanır, ürünün kalanına dokunulmaz.
  const sectors = new Map(data.assets.map(a => [a.id, a.sector])), written = new Map(existing.assets.map(a => [a.id, a.sector]))
  put.assets = (put.assets as Asset[]).map((a): Asset => written.get(a.id) ? { ...a, sector: written.get(a.id) } : a)
  for (const a of left.assets as Asset[]) { const sector = sectors.get(a.id); if (sector && !a.sector) (put.assets as Asset[]).push({ ...a, sector }) }
  // Kalan kayıtların kullandığı hesap ve ürün silinmez.
  const used = new Set<string>()
  for (const t of left.transactions as Transaction[]) for (const id of [t.accountId, t.toAccountId, t.assetId]) if (id) used.add(id)
  for (const m of left.months as Month[]) { m.rows.forEach(r => used.add(r.accountId)); m.prices.forEach(p => used.add(p.assetId)) }
  remove.accounts = remove.accounts.filter(id => !used.has(id)); remove.assets = remove.assets.filter(id => !used.has(id))
  return { put: put as unknown as TransferData, remove, kept }
}

export interface TransferChange { name: string; now: number; file: number }
export interface TransferComparison {
  /** Elle kapatılan ya da düzeltilen aylar: yüklemede uygulamadaki kayıt kalır. */
  months: Array<{ month: string; kept: boolean; close: TransferChange; contribution: TransferChange; result: TransferChange }>
  quantities: TransferChange[]
}

/** İki düzen birlikte kullanılırken: uygulamadaki kayıtlarla dosyanın ay ay ve ürün ürün farkı. Bir doların altı fark sayılmaz. */
export function compareTransfer(file: TransferFile, existing: TransferData): TransferComparison {
  const { data } = withoutTwins(file, { ...existing, transactions: [] })
  const run = (d: Pick<TransferData, 'accounts' | 'months'>) => new Map(computeMonths(d.months, propertyIds(d.accounts)).map(r => [r.month, r]))
  const own = run(existing), theirs = run({ accounts: [...existing.accounts, ...data.accounts], months: data.months })
  const change = (name: string, now: number, value: number): TransferChange => ({ name, now, file: value })
  const months = existing.months.flatMap(m => {
    const a = own.get(m.month), b = theirs.get(m.month)
    if (!a || !b) return []
    const row = {
      month: m.month, kept: !imported('months', m), close: change('Ay sonu', a.close, b.close),
      contribution: change('Net katkı', a.contribution - a.withdrawal, b.contribution - b.withdrawal), result: change('Getiri', a.result, b.result),
    }
    return [row.close, row.contribution, row.result].some(c => Math.abs(c.now - c.file) >= 1) ? [row] : []
  }).sort((a, b) => a.month < b.month ? 1 : -1)
  const held = (d: Pick<TransferData, 'transactions' | 'assets'>) => new Map(computePositions(d.transactions, d.assets).map(p => [plainName(p.asset.ticker), p]))
  if (!existing.transactions.length) return { months, quantities: [] }
  const mine = held(existing), listed = held(file)
  const quantities = [...new Set([...mine.keys(), ...listed.keys()])].sort().flatMap(k => {
    const a = mine.get(k), b = listed.get(k), now = a?.quantity ?? 0, value = b?.quantity ?? 0
    return near(now, value) || Math.abs(now - value) < 1e-6 ? [] : [change((a ?? b)!.asset.ticker, now, value)]
  })
  return { months, quantities }
}
