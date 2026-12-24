import { z } from 'zod'
import { loanSchema, planSchema, type Loan, type Plan } from './plans'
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
  plans: z.array(planSchema), loans: z.array(loanSchema),
})
export type TransferFile = z.infer<typeof fileSchema>
export interface TransferData { accounts: Account[]; assets: Asset[]; transactions: Transaction[]; months: Month[]; plans: Plan[]; loans: Loan[] }
const TABLES = ['accounts', 'assets', 'transactions', 'months', 'plans', 'loans'] as const
type Table = (typeof TABLES)[number]
type Row = { updatedAt: number; id?: string; month?: string }

export interface TransferPlan {
  put: TransferData
  /** Eski aktarımdan kalıp yeni dosyada olmayan kayıtların anahtarları. */
  remove: Record<Table, string[]>
  /** Elle yazıldığı ya da düzeltildiği için olduğu gibi bırakılanlar. */
  kept: Record<Table, number>
}

const keyOf = (r: Row) => r.month ?? r.id!
/** Aktarımla gelmiş ve sonradan değiştirilmemiş kayıt. */
const imported = (table: Table, r: Row) => r.updatedAt > 0 && r.updatedAt % DAY === 0 && (table === 'months' || table === 'plans' || r.id!.startsWith(PREFIX))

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
  if (!sound) throw new Error('Aktarım dosyasındaki kayıtlar birbiriyle uyuşmuyor.')
  return file
}

export function planTransfer(file: TransferFile, existing: TransferData): TransferPlan {
  const put: Record<Table, Row[]> = { accounts: [], assets: [], transactions: [], months: [], plans: [], loans: [] }
  const remove: TransferPlan['remove'] = { accounts: [], assets: [], transactions: [], months: [], plans: [], loans: [] }
  const kept: TransferPlan['kept'] = { accounts: 0, assets: 0, transactions: 0, months: 0, plans: 0, loans: 0 }
  const left: Record<Table, Row[]> = { accounts: [], assets: [], transactions: [], months: [], plans: [], loans: [] }
  for (const t of TABLES) {
    const incoming = new Map((file[t] as Row[]).map(r => [keyOf(r), r]))
    for (const r of existing[t] as Row[]) {
      const key = keyOf(r)
      if (!imported(t, r)) { if (incoming.delete(key)) kept[t]++; left[t].push(r) }
      else if (!incoming.has(key)) remove[t].push(key)
    }
    put[t] = [...incoming.values()]
  }
  // Kalan kayıtların kullandığı hesap ve ürün silinmez.
  const used = new Set<string>()
  for (const t of left.transactions as Transaction[]) for (const id of [t.accountId, t.toAccountId, t.assetId]) if (id) used.add(id)
  for (const m of left.months as Month[]) { m.rows.forEach(r => used.add(r.accountId)); m.prices.forEach(p => used.add(p.assetId)) }
  remove.accounts = remove.accounts.filter(id => !used.has(id)); remove.assets = remove.assets.filter(id => !used.has(id))
  return { put: put as unknown as TransferData, remove, kept }
}
