import Dexie, { type EntityTable } from 'dexie'
import type { Account, Asset, Month, Transaction } from '../engine/types'

/**
 * Yerel veritabanı (IndexedDB). Veri cihazdan çıkmaz.
 * Yayınlanmış bir `.version(n)` bloğu değiştirilmez; yeni sürüm eklenir ve testi yazılır.
 */
export class PortfolioDB extends Dexie {
  accounts!: EntityTable<Account, 'id'>
  assets!: EntityTable<Asset, 'id'>
  transactions!: EntityTable<Transaction, 'id'>
  months!: EntityTable<Month, 'month'>
  meta!: EntityTable<{ key: string; value: unknown }, 'key'>

  constructor(name = 'portfoy') {
    super(name)
    this.version(1).stores({
      accounts: 'id', assets: 'id', transactions: 'id, date, assetId, accountId', months: 'month', meta: 'key',
    })
  }
}

export const SCHEMA_VERSION = 1
export const db = new PortfolioDB()
