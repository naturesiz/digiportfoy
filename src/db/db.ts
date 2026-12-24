import Dexie, { type EntityTable } from 'dexie'
import type { BudgetEntry, BudgetItem, BudgetMonth } from '../engine/budget'
import type { ExpenseMonth, Loan, Plan } from '../engine/plans'
import type { Account, Asset, Month, Transaction } from '../engine/types'

/** Eşitleme bağlantısı; tek satırdır. `cursor` bu cihazın sunucudan aldığı son sürümdür. */
export interface Link { id: 'link'; code: string; vault: string; cursor: number }
/** Kaydın sunucudaki son bilinen hâli; `null` silinmiş demektir. */
export interface SyncBase { key: string; json: string | null }
/** İki cihazda birden değişen kaydın geride kalan hâli. */
export interface Replaced { id: number; key: string; json: string; at: number }

/**
 * Yerel veritabanı (IndexedDB). Cihazdan yalnız şifreli yedek ve şifreli eşitleme çıkar.
 * Yayınlanmış bir `.version(n)` bloğu değiştirilmez; yeni sürüm eklenir ve testi yazılır.
 */
export class PortfolioDB extends Dexie {
  accounts!: EntityTable<Account, 'id'>
  assets!: EntityTable<Asset, 'id'>
  transactions!: EntityTable<Transaction, 'id'>
  months!: EntityTable<Month, 'month'>
  plans!: EntityTable<Plan, 'id'>
  loans!: EntityTable<Loan, 'id'>
  expenses!: EntityTable<ExpenseMonth, 'month'>
  budgetItems!: EntityTable<BudgetItem, 'id'>
  budgetMonths!: EntityTable<BudgetMonth, 'month'>
  budgetEntries!: EntityTable<BudgetEntry, 'id'>
  meta!: EntityTable<{ key: string; value: unknown }, 'key'>
  sync!: EntityTable<Link, 'id'>
  syncBase!: EntityTable<SyncBase, 'key'>
  replaced!: EntityTable<Replaced, 'id'>

  constructor(name = 'portfoy') {
    super(name)
    this.version(1).stores({
      accounts: 'id', assets: 'id', transactions: 'id, date, assetId, accountId', months: 'month', meta: 'key',
      sync: 'id', syncBase: 'key', replaced: '++id',
    })
    this.version(2).stores({ plans: 'id', loans: 'id', expenses: 'month' })
    this.version(3).stores({ budgetItems: 'id', budgetMonths: 'month', budgetEntries: 'id, month' })
  }
}

/** Yedekteki kayıt türleri çoğalınca artar; eski uygulama tanımadığı yedeği açmak yerine güncelleme ister. */
export const SCHEMA_VERSION = 4
export const db = new PortfolioDB()
