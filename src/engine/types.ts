import { z } from 'zod'

// Uygulamanın güvenlik ilkesi (CSP) çalışma anında kod üretmeye izin vermez.
z.config({ jitless: true })

/** Kayıt şekilleri tek yerde: veritabanı, içe aktarma ve yedek aynı şemayı kullanır. */
const num = z.number().finite()
const positive = num.gt(0)
const nonNegative = num.min(0)
const text = z.string().max(500)
const id = z.string().min(1).max(200)

export const isoDate = z.string().refine(isIsoDate, 'Geçersiz tarih')
export const monthKey = z.string().regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/, 'Geçersiz ay')

export function isIsoDate(value: string) {
  if (!/^(19[5-9]\d|20\d{2})-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T12:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export const PROPERTY = 'Mülk'
export const ASSET_CLASSES = ['ETF', 'ABD hissesi', 'BIST', 'Fon', 'Emtia', 'Kripto', 'Nakit', 'Para piyasası', 'Tahvil', PROPERTY, 'Karma', 'Diğer'] as const

export const accountSchema = z.object({
  id, name: text.min(1),
  /** Aylık tablodaki "Class": sınıf dağılımı ve sınıf kârı bundan çıkar. Mülk portföy toplamına girmez. */
  assetClass: text.min(1),
  /** TL'ye bağlı pay, 0–1. Bilinmiyorsa null. */
  tlShare: num.min(0).max(1).nullable(),
  updatedAt: num,
})

export const assetSchema = z.object({
  id, ticker: text.min(1), name: text.min(1), assetClass: text.min(1), currency: text.min(1),
  /** Son bilinen birim fiyat, `currency` cinsinden. Bilinmiyorsa null. */
  price: nonNegative.nullable(),
  /** 1 USD kaç birim `currency` eder. USD için 1. */
  priceFx: positive,
  priceDate: isoDate.nullable(),
  /** Bundan önce yazılan fiyat ve günü, `currency` cinsinden. */
  previous: z.object({ price: nonNegative, date: isoDate }).nullable().optional(),
  /** Şirketin iş kolu; yazılmamışsa sınıfından anlaşılan kullanılır. */
  sector: text.optional(),
  updatedAt: num,
})

export const TX_TYPES = ['buy', 'sell', 'snapshot', 'income', 'deposit', 'withdraw', 'transfer'] as const
export type TxType = (typeof TX_TYPES)[number]
export const ASSET_TYPES: readonly TxType[] = ['buy', 'sell', 'snapshot', 'income']

export const transactionSchema = z.object({
  id, date: isoDate, type: z.enum(TX_TYPES),
  accountId: id,
  toAccountId: id.nullable(),
  assetId: id.nullable(),
  /** Nakit hareketlerinde ve gelirde tutar; fiyat 1 yazılır. */
  quantity: nonNegative,
  price: nonNegative,
  fee: nonNegative,
  currency: text.min(1),
  fx: positive,
  /** İşlem günündeki USD/TL kuru. TL maliyeti bununla hesaplanır; bilinmiyorsa null. */
  usdTry: positive.nullable(),
  note: text,
  /** Aynı gündeki işlemlerin sırası. */
  seq: num,
  updatedAt: num,
}).superRefine((t, ctx) => {
  if (ASSET_TYPES.includes(t.type) && !t.assetId) ctx.addIssue({ code: 'custom', message: 'Varlık seçilmeli' })
  if (t.type === 'transfer' && (!t.toAccountId || t.toAccountId === t.accountId)) {
    ctx.addIssue({ code: 'custom', message: 'Transfer için iki farklı hesap gerekir' })
  }
  if (t.type !== 'snapshot' && t.quantity === 0) ctx.addIssue({ code: 'custom', message: 'Miktar sıfır olamaz' })
})

export const monthRowSchema = z.object({
  accountId: id,
  /** Yalnız ilk ayda kullanılır; sonraki aylar önceki kapanıştan başlar. */
  open: num.nullable(),
  contribution: nonNegative,
  withdrawal: nonNegative,
  /** Hesaplar arası net transfer: gelen artı, giden eksi. Ay toplamı sıfırdır. */
  transfer: num,
  close: num,
})

export const monthPriceSchema = z.object({ assetId: id, price: nonNegative, fx: positive })

export const monthSchema = z.object({
  month: monthKey,
  /** Ay sonu USD/TL kuru ve ürün fiyatları; ürün bazında kâr/zarar bunlardan çıkar. */
  usdTry: positive.nullable(),
  prices: z.array(monthPriceSchema),
  rows: z.array(monthRowSchema).min(1),
  salary: nonNegative.nullable(),
  expenses: nonNegative.nullable(),
  /** Eski programdan gelen getiri; yalnız karşılaştırma içindir, hesaba girmez. */
  statedReturn: num.nullable(),
  note: text,
  updatedAt: num,
}).superRefine((m, ctx) => {
  if (new Set(m.rows.map(r => r.accountId)).size !== m.rows.length) {
    ctx.addIssue({ code: 'custom', message: 'Aynı hesap iki kez yazılmış' })
  }
  if (new Set(m.prices.map(p => p.assetId)).size !== m.prices.length) {
    ctx.addIssue({ code: 'custom', message: 'Aynı ürünün fiyatı iki kez yazılmış' })
  }
  if (Math.abs(m.rows.reduce((sum, r) => sum + r.transfer, 0)) > 0.01) {
    ctx.addIssue({ code: 'custom', message: 'Transferlerin toplamı sıfır olmalı' })
  }
})

export type Account = z.infer<typeof accountSchema>
export type Asset = z.infer<typeof assetSchema>
export type Transaction = z.infer<typeof transactionSchema>
export type MonthRow = z.infer<typeof monthRowSchema>
export type Month = z.infer<typeof monthSchema>
