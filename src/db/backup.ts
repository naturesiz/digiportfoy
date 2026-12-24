import { z } from 'zod'
import { budgetEntrySchema, budgetItemSchema, budgetMonthSchema } from '../engine/budget'
import { expenseMonthSchema, loanSchema, planSchema } from '../engine/plans'
import { accountSchema, assetSchema, monthSchema, transactionSchema } from '../engine/types'
import { SCHEMA_VERSION } from './db'
import type { Data } from './repo'

/**
 * Şifreli yedek: AES-256-GCM, anahtar paroladan PBKDF2-SHA-256 ile türetilir.
 * Parola hiçbir yerde saklanmaz; unutulursa yedek açılamaz.
 */
const ITERATIONS = 600_000
export const MIN_PASSWORD = 10

const base64 = z.string().regex(/^[A-Za-z0-9+/]+=*$/)
const envelopeSchema = z.object({
  app: z.literal('portfoy'), format: z.literal(1),
  iterations: z.number().int().min(100_000).max(5_000_000),
  createdAt: z.number(), salt: base64, iv: base64, data: base64,
})
const contentSchema = z.object({
  schemaVersion: z.number().int(),
  accounts: z.array(accountSchema), assets: z.array(assetSchema),
  transactions: z.array(transactionSchema), months: z.array(monthSchema),
  // Eski sürüm yedeklerinde bu kayıtlar yoktur.
  plans: z.array(planSchema).default([]), loans: z.array(loanSchema).default([]), expenses: z.array(expenseMonthSchema).default([]),
  budgetItems: z.array(budgetItemSchema).default([]), budgetMonths: z.array(budgetMonthSchema).default([]), budgetEntries: z.array(budgetEntrySchema).default([]),
})

function encode(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const decode = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function createBackup(data: Data, password: string): Promise<string> {
  if (password.length < MIN_PASSWORD) throw new Error(`Parola en az ${MIN_PASSWORD} karakter olmalı.`)
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, ITERATIONS)
  const content = new TextEncoder().encode(JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...data }))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, content)
  return JSON.stringify({
    app: 'portfoy', format: 1, iterations: ITERATIONS, createdAt: Date.now(),
    salt: encode(salt), iv: encode(iv), data: encode(new Uint8Array(sealed)),
  })
}

export async function openBackup(text: string, password: string): Promise<{ data: Data; createdAt: number }> {
  let json: unknown
  try { json = JSON.parse(text) } catch { throw new Error('Bu bir yedek dosyası değil.') }
  const envelope = envelopeSchema.safeParse(json)
  if (!envelope.success) throw new Error('Bu bir Portföy yedeği değil ya da dosya bozulmuş.')
  const { salt, iv, data, iterations, createdAt } = envelope.data
  let plain: ArrayBuffer
  try {
    const key = await deriveKey(password, decode(salt), iterations)
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv) }, key, decode(data))
  } catch { throw new Error('Yedek açılamadı: parola yanlış ya da dosya bozulmuş.') }
  const raw: unknown = JSON.parse(new TextDecoder().decode(plain))
  const version = z.object({ schemaVersion: z.number() }).safeParse(raw)
  if (version.success && version.data.schemaVersion > SCHEMA_VERSION) throw new Error('Yedek daha yeni bir sürümden. Önce uygulamayı güncelle.')
  const parsed = contentSchema.safeParse(raw)
  if (!parsed.success) throw new Error('Yedekteki kayıtlar geçersiz.')
  const { schemaVersion: _, ...content } = parsed.data
  check(content)
  return { data: content, createdAt }
}

function check(data: Data) {
  const accounts = new Set(data.accounts.map(a => a.id)), assets = new Set(data.assets.map(a => a.id))
  const unique = accounts.size === data.accounts.length && assets.size === data.assets.length
    && new Set(data.transactions.map(t => t.id)).size === data.transactions.length
    && new Set(data.months.map(m => m.month)).size === data.months.length
    && new Set(data.plans.map(p => p.id)).size === data.plans.length && new Set(data.loans.map(l => l.id)).size === data.loans.length
    && new Set(data.expenses.map(m => m.month)).size === data.expenses.length
    && new Set(data.budgetItems.map(i => i.id)).size === data.budgetItems.length && new Set(data.budgetMonths.map(m => m.month)).size === data.budgetMonths.length
    && new Set(data.budgetEntries.map(e => e.id)).size === data.budgetEntries.length
  const linked = data.transactions.every(t => accounts.has(t.accountId) && (!t.toAccountId || accounts.has(t.toAccountId)) && (!t.assetId || assets.has(t.assetId)))
    && data.months.every(m => m.rows.every(r => accounts.has(r.accountId)))
  if (!unique || !linked) throw new Error('Yedekteki kayıtlar birbiriyle uyuşmuyor.')
}
