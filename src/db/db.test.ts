// @vitest-environment node
import 'fake-indexeddb/auto'
import { createBackup, openBackup } from './backup'
import { demoData } from './demo'
import { db } from './db'
import { clearAll, deleteAccount, readAll, replaceAll, saveMonth } from './repo'
import { assetSchema, monthSchema, transactionSchema } from '../engine/types'
import { computePositions } from '../engine/positions'

const demo = demoData('2026-06')

it('örnek veri şemaya uyar ve çelişki içermez', () => {
  demo.assets.forEach(a => assetSchema.parse(a)); demo.transactions.forEach(t => transactionSchema.parse(t)); demo.months.forEach(m => monthSchema.parse(m))
  expect(computePositions(demo.transactions, demo.assets).flatMap(p => p.issues)).toEqual([])
})
it('şifreli yedek geri açılır, düz metin sızdırmaz, yanlış parolayı reddeder', async () => {
  const file = await createBackup(demo, 'uzun-bir-parola')
  expect(file).not.toContain('Örnek')
  expect((await openBackup(file, 'uzun-bir-parola')).data).toEqual(demo)
  await expect(openBackup(file, 'yanlis-bir-parola')).rejects.toThrow('parola')
  const broken = JSON.parse(file) as { data: string }
  broken.data = (broken.data[0] === 'A' ? 'B' : 'A') + broken.data.slice(1)
  await expect(openBackup(JSON.stringify(broken), 'uzun-bir-parola')).rejects.toThrow('bozulmuş')
  await expect(openBackup('{}', 'x')).rejects.toThrow('yedeği değil')
  await expect(createBackup(demo, 'kisa')).rejects.toThrow('en az')
})
it('bağı kopuk yedeği almaz', async () => {
  const file = await createBackup({ ...demo, accounts: [] }, 'uzun-bir-parola')
  await expect(openBackup(file, 'uzun-bir-parola')).rejects.toThrow('uyuşmuyor')
})
it('yarıda kalan geri yükleme eski veriyi bozmaz', async () => {
  await replaceAll(demo)
  await expect(replaceAll({ ...demo, transactions: [demo.transactions[0]!, demo.transactions[0]!] })).rejects.toThrow()
  expect((await readAll()).transactions).toHaveLength(demo.transactions.length)
})
it('kullanılan hesabı silmez, geçersiz ayı yazmaz; temizlik her şeyi siler', async () => {
  await replaceAll(demo)
  await expect(deleteAccount('ornek-banka')).rejects.toThrow('kullanılıyor')
  await expect(saveMonth({ ...demo.months[0]!, month: 'x' })).rejects.toThrow()
  await clearAll()
  expect(await db.months.count() + await db.transactions.count() + await db.accounts.count()).toBe(0)
})
