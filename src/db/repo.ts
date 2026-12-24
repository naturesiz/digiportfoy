import { db } from './db'
import type { ImportPlan } from '../engine/importer'
import { budgetEntrySchema, budgetItemSchema, budgetMonthSchema, mergeBudget, type BudgetData, type BudgetEntry, type BudgetItem, type BudgetMonth } from '../engine/budget'
import { withPrevious } from '../engine/prices'
import { planTransfer, type TransferFile } from '../engine/transfer'
import { undoLoad } from '../engine/undo'
import { expenseMonthSchema, loanSchema, planSchema, type ExpenseMonth, type Loan, type Plan } from '../engine/plans'
import { accountSchema, assetSchema, monthSchema, transactionSchema, type Account, type Asset, type Month, type Transaction } from '../engine/types'

const all = () => [db.accounts, db.assets, db.transactions, db.months, db.plans, db.loans, db.expenses, db.budgetItems, db.budgetMonths, db.budgetEntries, db.meta]
const changed = () => db.meta.put({ key: 'changedAt', value: Date.now() })

export async function readAll() {
  return db.transaction('r', all(), async () => ({
    accounts: await db.accounts.toArray(), assets: await db.assets.toArray(),
    transactions: await db.transactions.toArray(), months: await db.months.toArray(),
    plans: await db.plans.toArray(), loans: await db.loans.toArray(), expenses: await db.expenses.toArray(),
    budgetItems: await db.budgetItems.toArray(), budgetMonths: await db.budgetMonths.toArray(), budgetEntries: await db.budgetEntries.toArray(),
  }))
}
export type Data = Awaited<ReturnType<typeof readAll>>

export const saveAccount = (a: Account) => db.transaction('rw', all(), async () => {
  accountSchema.parse(a)
  const same = await db.accounts.filter(x => x.id !== a.id && x.name.toLocaleLowerCase('tr-TR') === a.name.toLocaleLowerCase('tr-TR')).count()
  if (same) throw new Error('Bu adda bir hesap var.')
  await db.accounts.put(a); await changed()
})
/** Ürünleri yazar; fiyatı değişenin eski fiyatı önceki fiyat olarak kalır. */
async function putAssets(assets: Asset[]) {
  const old = await db.assets.bulkGet(assets.map(a => a.id))
  await db.assets.bulkPut(assets.map((a, i) => assetSchema.parse(withPrevious(a, old[i]))))
}
export const saveAsset = (a: Asset) => db.transaction('rw', all(), async () => { await putAssets([a]); await changed() })
export const saveMonth = (m: Month, assets: Asset[] = []) => db.transaction('rw', all(), async () => {
  await db.months.put(monthSchema.parse(m))
  await putAssets(assets)
  await db.meta.delete('draft:' + m.month); await changed()
})
export const savePrices = (assets: Asset[], usdTry: number | null) => db.transaction('rw', all(), async () => {
  await putAssets(assets)
  if (usdTry !== null) await db.meta.put({ key: 'usdTry', value: usdTry })
  await changed()
})
export const deleteMonth = (month: string) => db.transaction('rw', all(), async () => { await db.months.delete(month); await changed() })
export const deleteTransaction = (id: string) => db.transaction('rw', all(), async () => { await db.transactions.delete(id); await changed() })

export const savePlan = (p: Plan) => db.transaction('rw', all(), async () => { await db.plans.put(planSchema.parse(p)); await changed() })
export const saveLoan = (l: Loan) => db.transaction('rw', all(), async () => { await db.loans.put(loanSchema.parse(l)); await changed() })
export const deleteLoan = (id: string) => db.transaction('rw', all(), async () => { await db.loans.delete(id); await changed() })
/** Dosyadaki ayları yazar; aynı ayın eski dökümünün yerine geçer, dosyada olmayan aylara dokunmaz. */
export const saveExpenses = (months: ExpenseMonth[]) => db.transaction('rw', all(), async () => {
  await db.expenses.bulkPut(months.map(m => expenseMonthSchema.parse(m))); await changed()
})
export const deleteExpenses = () => db.transaction('rw', all(), async () => { await db.expenses.clear(); await changed() })

/** Bir ayın planı ve o sırada eklenen ya da değişen kalemler birlikte yazılır. */
export const saveBudget = (months: BudgetMonth[], items: BudgetItem[] = []) => db.transaction('rw', all(), async () => {
  await db.budgetItems.bulkPut(items.map(i => budgetItemSchema.parse(i))); await db.budgetMonths.bulkPut(months.map(m => budgetMonthSchema.parse(m))); await changed()
})
export const saveBudgetEntry = (e: BudgetEntry) => db.transaction('rw', all(), async () => {
  if (!await db.budgetItems.get(e.itemId)) throw new Error('Bu bütçe kalemi silinmiş.')
  await db.budgetEntries.put(budgetEntrySchema.parse(e)); await changed()
})
export const deleteBudgetEntry = (id: string) => db.transaction('rw', all(), async () => { await db.budgetEntries.delete(id); await changed() })
/** Kaydı olan kalem silinmez; yalnız planda duruyorsa planlardan da çıkar. */
export const deleteBudgetItem = (id: string) => db.transaction('rw', all(), async () => {
  if (await db.budgetEntries.filter(e => e.itemId === id).count()) throw new Error('Bu kalemde kayıt var. Önce kayıtlarını sil ya da başka kaleme taşı.')
  for (const m of await db.budgetMonths.toArray()) if (m.lines.some(l => l.itemId === id)) await db.budgetMonths.put({ ...m, lines: m.lines.filter(l => l.itemId !== id), updatedAt: Date.now() })
  await db.budgetItems.delete(id); await changed()
})
/** Dosya yüklenmeden önceki kayıtlar; yalnız bu cihazda ve yalnız son yükleme için durur. Metin olarak saklanır ki her okumada açılmasın. */
const BEFORE = 'beforeLoad'
const remember = async () => db.meta.put({ key: BEFORE, value: { at: Date.now(), json: JSON.stringify(await readAll()) } })
export const lastLoad = (meta: ReadonlyMap<string, unknown>) => (meta.get(BEFORE) as { at: number } | undefined)?.at ?? null
/** Son yüklemeyi geri alır; yüklemeden sonra yazılanlar kalır. */
export const undoLastLoad = () => db.transaction('rw', all(), async () => {
  const saved = (await db.meta.get(BEFORE))?.value as { at: number; json: string } | undefined
  if (!saved) throw new Error('Geri alınacak yükleme yok.')
  const now = await readAll(), next = undoLoad(JSON.parse(saved.json) as Data, now, saved.at)
  for (const name of Object.keys(now) as Array<keyof Data>) {
    const table = db[name] as unknown as { bulkDelete(keys: string[]): Promise<void>; bulkPut(rows: unknown[]): Promise<unknown> }
    const key = (r: object) => { const { id, month } = r as { id?: string; month?: string }; return id ?? month! }, stay = new Set(next[name].map(key))
    await table.bulkDelete(now[name].map(key).filter(k => !stay.has(k))); await table.bulkPut(next[name])
  }
  await db.meta.delete(BEFORE); await changed()
})
async function putBudget(file: BudgetData) {
  const { put, remove, kept } = mergeBudget(file, { budgetItems: await db.budgetItems.toArray(), budgetMonths: await db.budgetMonths.toArray(), budgetEntries: await db.budgetEntries.toArray() })
  await db.budgetEntries.bulkDelete(remove.budgetEntries); await db.budgetMonths.bulkDelete(remove.budgetMonths); await db.budgetItems.bulkDelete(remove.budgetItems)
  await db.budgetItems.bulkPut(put.budgetItems.map(i => budgetItemSchema.parse(i))); await db.budgetMonths.bulkPut(put.budgetMonths.map(m => budgetMonthSchema.parse(m)))
  await db.budgetEntries.bulkPut(put.budgetEntries.map(e => budgetEntrySchema.parse(e)))
  return kept
}
/** Excel bütçe dosyası: önceki dosyanın yerine geçer, elle yazılanlara dokunmaz. */
export const applyBudget = (file: BudgetData) => db.transaction('rw', all(), async () => { await remember(); const kept = await putBudget(file); await changed(); return kept })

/** Yeni varlık ya da hesap, işlemle birlikte yazılır; biri başarısızsa hiçbiri kalmaz. */
export const saveTransaction = (t: Transaction, asset?: Asset, account?: Account) => db.transaction('rw', all(), async () => {
  if (account) await db.accounts.put(accountSchema.parse(account))
  if (asset) await db.assets.put(assetSchema.parse(asset))
  await db.transactions.put(transactionSchema.parse(t)); await changed()
})

export async function deleteAccount(id: string) {
  await db.transaction('rw', all(), async () => {
    const used = await db.transactions.filter(t => t.accountId === id || t.toAccountId === id).count()
      + await db.months.filter(m => m.rows.some(r => r.accountId === id)).count()
    if (used) throw new Error('Bu hesap işlemlerde ya da ay kapanışlarında kullanılıyor.')
    await db.accounts.delete(id); await changed()
  })
}

export async function applyImport(plan: ImportPlan) {
  if (plan.errors.length) throw new Error('Hatalı dosya alınamaz.')
  await db.transaction('rw', all(), async () => {
    await db.accounts.bulkPut(plan.accounts.map(x => accountSchema.parse(x)))
    await db.assets.bulkPut(plan.assets.map(x => assetSchema.parse(x)))
    await db.transactions.bulkPut(plan.transactions.map(x => transactionSchema.parse(x)))
    await db.months.bulkPut(plan.months.map(x => monthSchema.parse(x)))
    await changed()
  })
}

/** Numbers ve bütçe aktarımı: öncekinin yerine geçer, elle yazılanlara dokunmaz. Eldeki kayıtlar işlemin içinde okunur. */
export const applyTransfer = (file: TransferFile, take?: ReadonlySet<string>) => db.transaction('rw', all(), async () => {
  await remember()
  const { put, remove, kept } = planTransfer(file, await readAll(), take)
  await db.transactions.bulkDelete(remove.transactions); await db.months.bulkDelete(remove.months); await db.loans.bulkDelete(remove.loans)
  await db.plans.bulkDelete(remove.plans as Plan['id'][]); await db.assets.bulkDelete(remove.assets); await db.accounts.bulkDelete(remove.accounts)
  await db.accounts.bulkPut(put.accounts); await db.assets.bulkPut(put.assets); await db.transactions.bulkPut(put.transactions)
  await db.months.bulkPut(put.months); await db.plans.bulkPut(put.plans); await db.loans.bulkPut(put.loans)
  await db.expenses.bulkDelete(remove.expenses); await db.expenses.bulkPut(put.expenses)
  if (file.budget) await putBudget(file.budget)
  await changed()
  return kept
})

/** Her şeyi verilen verilerle değiştirir. Hata olursa eski veriler yerinde kalır. */
export async function replaceAll(data: Data, meta: Record<string, unknown> = {}) {
  await db.transaction('rw', all(), async () => {
    const theme = await db.meta.get('theme')
    for (const table of all()) await table.clear()
    await db.accounts.bulkAdd(data.accounts); await db.assets.bulkAdd(data.assets)
    await db.transactions.bulkAdd(data.transactions); await db.months.bulkAdd(data.months)
    await db.plans.bulkAdd(data.plans); await db.loans.bulkAdd(data.loans); await db.expenses.bulkAdd(data.expenses)
    await db.budgetItems.bulkAdd(data.budgetItems); await db.budgetMonths.bulkAdd(data.budgetMonths); await db.budgetEntries.bulkAdd(data.budgetEntries)
    if (theme) await db.meta.put(theme)
    for (const [key, value] of Object.entries(meta)) await db.meta.put({ key, value })
  })
}
/** Yalnız bu cihazı boşaltır: önce eşitleme bağlantısı kesilir ki silme diğer cihazlara geçmesin. */
export const clearAll = () => db.transaction('rw', [...all(), db.sync, db.syncBase, db.replaced], async () => {
  await db.sync.clear(); await db.syncBase.clear(); await db.replaced.clear()
  await replaceAll({ accounts: [], assets: [], transactions: [], months: [], plans: [], loans: [], expenses: [], budgetItems: [], budgetMonths: [], budgetEntries: [] })
})
export const setMeta = (key: string, value: unknown) => db.meta.put({ key, value })
