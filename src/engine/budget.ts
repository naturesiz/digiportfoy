import { z } from 'zod'
import { hasSpending } from './expenses'
import { shiftMonth } from './months'
import type { ExpenseMonth, Loan } from './plans'
import { isoDate, monthKey } from './types'
import type { Cell, Sheet } from './xlsx'

/**
 * Bütçe üç türden oluşur. Birikim gider değildir. Bir kalemin gerçekleşeni tek yerden gelir: ya elle yazılan kayıtlar,
 * ya Harcama'daki kart ekstresi, ya da Kredi'deki taksitler. Böylece aynı harcama iki kez sayılmaz.
 */
export const BUDGET_KINDS = ['income', 'expense', 'saving'] as const
export type BudgetKind = (typeof BUDGET_KINDS)[number]
export const SOURCES = ['card', 'loan'] as const

const num = z.number().finite(), id = z.string().min(1).max(200), currency = z.enum(['TRY', 'USD'])
export const budgetItemSchema = z.object({
  id, name: z.string().min(1).max(100), kind: z.enum(BUDGET_KINDS), currency,
  /** Gerçekleşenin geldiği yer; null ise elle yazılır. */
  source: z.enum(SOURCES).nullable(),
  order: num, updatedAt: num,
})
/** Bir ayın planı; tutarlar kalemin para birimindedir. */
export const budgetMonthSchema = z.object({ month: monthKey, lines: z.array(z.object({ itemId: id, amount: num.min(0).max(1e12) })).max(200),
  /** Elle yazılan, dolar: ayın ele geçen geliri ile vergi ve kesintileri. */
  received: num.min(0).max(1e12).optional(), tax: num.min(0).max(1e12).optional(), updatedAt: num })
export const budgetEntrySchema = z.object({
  id, date: isoDate,
  /** Hangi ayın bütçesine yazıldığı; ay sonunda gelen maaş gelecek ayın geliri olabilir. */
  month: monthKey,
  itemId: id, amount: num, note: z.string().max(500), updatedAt: num,
})
export type BudgetItem = z.infer<typeof budgetItemSchema>
export type BudgetMonth = z.infer<typeof budgetMonthSchema>
export type BudgetEntry = z.infer<typeof budgetEntrySchema>
export interface BudgetData { budgetItems: BudgetItem[]; budgetMonths: BudgetMonth[]; budgetEntries: BudgetEntry[] }

/** Tutarı ayın kuruyla istenen para birimine çevirir. */
export type Convert = (amount: number, currency: 'TRY' | 'USD', month: string) => number

export interface BudgetLine {
  item: BudgetItem; plan: number; actual: number
  /** Plandan kalan; aşıldıysa eksi. */
  remaining: number
  /** Gerçekleşen ÷ plan; plan yoksa null. */
  share: number | null
}
export interface BudgetTotals { plan: Record<BudgetKind, number>; actual: Record<BudgetKind, number> }
export interface BudgetView extends BudgetTotals {
  lines: BudgetLine[]
  /** Planda gelirin daha hiçbir kaleme verilmemiş kısmı ve elde kalan. */
  unassigned: number; left: number
  /** Birikim ÷ gelir. */
  savingPlan: number | null; savingActual: number | null
  /** (Gelir − gider) ÷ gelir. */
  notSpent: number | null
}

export interface BudgetSources { items: BudgetItem[]; months: BudgetMonth[]; entries: BudgetEntry[]; expenses: ExpenseMonth[]; loans: Loan[]; instalment: (loan: Loan, month: string) => number }

/** Verilen ayların toplam planı ve gerçekleşeni. */
export function budgetView(s: BudgetSources, months: string[], convert: Convert): BudgetView {
  const wanted = new Set(months), plan = new Map<string, number>(), actual = new Map<string, number>()
  const byId = new Map(s.items.map(i => [i.id, i])), add = (map: Map<string, number>, key: string, v: number) => map.set(key, (map.get(key) ?? 0) + v)
  for (const m of s.months) if (wanted.has(m.month)) for (const l of m.lines) { const item = byId.get(l.itemId); if (item) add(plan, item.id, convert(l.amount, item.currency, m.month)) }
  // Ekstresi ya da kredisi bağlı kalem, o ay için bilgi varsa oradan okunur; yoksa elle yazılanlar geçerlidir.
  const linked = new Set<string>()
  for (const item of s.items) if (item.source) for (const month of months) {
    const tl = item.source === 'card' ? cardTotal(s.expenses, month) : s.loans.reduce((sum, l) => sum + s.instalment(l, month), 0) || null
    if (tl !== null) { add(actual, item.id, convert(tl, 'TRY', month)); linked.add(item.id + month) }
  }
  for (const e of s.entries) { const item = byId.get(e.itemId); if (item && wanted.has(e.month) && !linked.has(item.id + e.month)) add(actual, item.id, convert(e.amount, item.currency, e.month)) }
  const lines = s.items.toSorted((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'tr')).map(item => {
    const p = plan.get(item.id) ?? 0, a = actual.get(item.id) ?? 0
    return { item, plan: p, actual: a, remaining: p - a, share: p > 0 ? a / p : null }
  })
  const total = (key: 'plan' | 'actual') => Object.fromEntries(BUDGET_KINDS.map(k => [k, lines.filter(l => l.item.kind === k).reduce((sum, l) => sum + l[key], 0)])) as Record<BudgetKind, number>
  const p = total('plan'), a = total('actual')
  return {
    lines, plan: p, actual: a, unassigned: p.income - p.expense - p.saving, left: a.income - a.expense - a.saving,
    savingPlan: p.income > 0 ? p.saving / p.income : null, savingActual: a.income > 0 ? a.saving / a.income : null, notSpent: a.income > 0 ? (a.income - a.expense) / a.income : null,
  }
}
/** Pasta dilimleri: en büyük beş kalem, kalanı "Diğer". İadesi harcamasını aşan kalem dilim olmaz. */
export function slices(lines: BudgetLine[], kind: BudgetKind, size = 5): Array<{ name: string; value: number }> {
  const list = lines.filter(l => l.item.kind === kind && l.actual > 0).sort((a, b) => b.actual - a.actual).map(l => ({ name: l.item.name, value: l.actual }))
  const rest = list.slice(size).reduce((s, x) => s + x.value, 0)
  return list.length > size + 1 ? [...list.slice(0, size), { name: 'Diğer', value: rest }] : list
}
/** Ayın ekstre toplamı, TL; ekstresi yüklenmemişse null. */
function cardTotal(expenses: ExpenseMonth[], month: string) {
  const m = expenses.find(e => e.month === month)
  return m && hasSpending(m) ? m.rows.filter(r => r.kind === 'spend').reduce((s, r) => s + r.amount, 0) : null
}
/** Kalemin gerçekleşeni bu ay ekstreden mi, krediden mi geliyor? */
export const linkedTo = (item: BudgetItem, month: string, s: Pick<BudgetSources, 'expenses' | 'loans' | 'instalment'>) =>
  item.source === 'card' && cardTotal(s.expenses, month) !== null ? 'card' : item.source === 'loan' && s.loans.some(l => s.instalment(l, month) > 0) ? 'loan' : null

/** Kayıtlar yeniden eskiye. */
export const byNewest = (a: BudgetEntry, b: BudgetEntry) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt || b.id.localeCompare(a.id, 'en', { numeric: true })
/** Her kayıttan sonra kalan: ilk kayıttan beri gelir − gider − birikim. */
export function runningBalance(entries: BudgetEntry[], items: BudgetItem[], convert: Convert) {
  const byId = new Map(items.map(i => [i.id, i])), after = new Map<string, number>()
  let balance = 0
  for (const e of entries.toSorted(byNewest).toReversed()) {
    const item = byId.get(e.itemId)
    if (item) balance += convert(e.amount, item.currency, e.month) * (item.kind === 'income' ? 1 : -1)
    after.set(e.id, balance)
  }
  return { after, balance }
}
/** Plan ile gerçekleşen, yığılmış üç parça: planın içinde kalan, plandan artan ve planı aşan. */
export const planParts = (plan: number, actual: number): [number, number, number] => [Math.max(0, Math.min(plan, actual)), Math.max(0, plan - actual), Math.max(0, actual - plan)]

/** Gelir ayın bu gününde ya da sonrasında geldiyse sonraki ayın bütçesine yazılır. */
export const budgetMonthOf = (date: string, kind: BudgetKind, lateDay: number | null) =>
  kind === 'income' && lateDay !== null && Number(date.slice(8, 10)) >= lateDay ? shiftMonth(date.slice(0, 7), 1) : date.slice(0, 7)

/** Ayın ne kadarı geçti? Geçmiş ay 1, gelecek ay 0. */
export function elapsed(months: string[], today: string) {
  const days = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate(), now = today.slice(0, 7)
  const total = months.reduce((s, m) => s + days(m), 0)
  return total ? months.reduce((s, m) => s + (m < now ? days(m) : m === now ? Number(today.slice(8, 10)) : 0), 0) / total : 0
}

/** Excel bütçe dosyasından gelen kayıtların kimliği. Elle değiştirilen kayıt `updatedAt` damgasını kaybeder ve korunur. */
const PREFIX = 'butce:', DAY = 86_400_000
const KIND_NAMES: Record<string, BudgetKind> = { income: 'income', gelir: 'income', expenses: 'expense', expense: 'expense', gider: 'expense', giderler: 'expense', savings: 'saving', saving: 'saving', birikim: 'saving' }
const words = (c: Cell | undefined) => typeof c === 'string' ? c.trim() : ''
const kindOf = (c: Cell | undefined) => KIND_NAMES[words(c).toLocaleLowerCase('en-US')]
/** Excel gün sayısı ya da yazılı tarih. */
function dateOf(c: Cell | undefined) {
  if (typeof c === 'number' && c > 30_000 && c < 80_000) return new Date(Math.round((c - 25_569) * DAY)).toISOString().slice(0, 10)
  return typeof c === 'string' && /^\d{4}-\d{2}-\d{2}/.test(c) ? c.slice(0, 10) : null
}
const slug = (name: string) => name.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim()

export interface BudgetImport extends BudgetData { first: string; last: string; skipped: number; dropped: string[] }

/**
 * Bütçe çalışma kitabını okur. Plan sayfasında her tür başlığının satırında ay tarihleri, altında kalemler vardır;
 * kayıt sayfasında Date, Type, Category, Amount sütunları. Geliri ve gideri birlikte yazılmış son aydan sonraki kayıtlar alınmaz;
 * o yılın kalan aylarının planı alınır, çünkü yıllık özet bütün yılın bütçesiyle karşılaştırır.
 */
export function readBudgetSheets(sheets: ReadonlyMap<string, Sheet>, day: string): BudgetImport {
  const stamp = Date.parse(day + 'T00:00:00Z'), items = new Map<string, BudgetItem>(), plans = new Map<string, Map<string, number>>()
  const itemOf = (kind: BudgetKind, name: string) => {
    const key = `${PREFIX}${kind}:${slug(name)}`
    if (!items.has(key)) items.set(key, { id: key, name: name.replace(/\s+/g, ' ').slice(0, 100), kind, currency: 'TRY', source: null, order: items.size, updatedAt: stamp })
    return key
  }
  const entries: BudgetEntry[] = [], dollars = new Map<string, { received?: number; tax?: number }>()
  let skipped = 0
  for (const sheet of sheets.values()) {
    const head = sheet.findIndex(r => r.some(c => words(c) === 'Date') && r.some(c => words(c) === 'Category') && r.some(c => words(c) === 'Amount'))
    if (head >= 0) {
      const at = (name: string) => sheet[head]!.findIndex(c => words(c) === name)
      const col = { date: at('Date'), type: at('Type'), category: at('Category'), amount: at('Amount'), details: at('Details'), effective: at('Effective Date'), remark: at('REMARK') }
      sheet.slice(head + 1).forEach((row, i) => {
        const date = dateOf(row[col.date]), kind = kindOf(row[col.type]), name = words(row[col.category]), amount = row[col.amount]
        if (!date || !kind || !name) return
        if (typeof amount !== 'number' || amount === 0) { skipped++; return }
        const note = [row[col.details], row[col.remark]].map(words).filter(Boolean).join(' · ').slice(0, 500)
        entries.push({ id: `${PREFIX}${i + 1}`, date, month: (dateOf(row[col.effective]) ?? date).slice(0, 7), itemId: itemOf(kind, name), amount, note, updatedAt: stamp })
      })
      continue
    }
    let kind: BudgetKind | undefined, months: Array<string | null> = [], label = -1
    for (const row of sheet) {
      const title = row.findIndex(c => kindOf(c)), dates = row.map(c => dateOf(c)?.slice(0, 7) ?? null)
      if (title >= 0 && dates.filter(Boolean).length >= 6) { kind = kindOf(row[title]); months = dates; label = title; continue }
      const name = label >= 0 ? words(row[label]) : ''
      if (/^(total|toplam)/i.test(name)) kind = undefined
      // Gelir tablosunun altındaki dolar satırları: ele geçen ile vergi ve kesintiler.
      const extra = /^ger[cç]ekle[sş]en \$/i.test(name) ? 'received' : /^vergi.*\$/i.test(name) ? 'tax' : null
      if (extra) { row.forEach((v, c) => { const month = months[c]; if (month && typeof v === 'number' && v > 0) dollars.set(month, { ...dollars.get(month), [extra]: v }) }); continue }
      if (!kind || !name || /^enter .* category$/i.test(name)) continue
      row.forEach((v, c) => {
        const month = months[c]
        if (!month || typeof v !== 'number' || v < 0) return
        const plan = plans.get(month) ?? new Map<string, number>(), key = itemOf(kind!, name)
        if (v) plan.set(key, v)
        plans.set(month, plan)
      })
    }
  }
  if (!items.size) throw new Error('Bu dosyada bütçe sayfaları bulunamadı.')
  const kinds = new Map([...items.values()].map(i => [i.id, i.kind])), written = new Map<string, Set<BudgetKind>>()
  for (const e of entries) written.set(e.month, (written.get(e.month) ?? new Set()).add(kinds.get(e.itemId)!))
  const complete = [...written].filter(([, k]) => k.has('income') && k.has('expense')).map(([m]) => m).sort().at(-1)
  const filled = [...plans].filter(([, p]) => p.size).map(([m]) => m).sort(), last = complete ?? filled.at(-1)
  if (!last) throw new Error('Bu dosyada tutar bulunamadı.')
  const months = filled.filter(m => m <= last.slice(0, 4) + '-12'), kept = entries.filter(e => e.month <= last)
  return {
    budgetItems: [...items.values()], budgetEntries: kept,
    budgetMonths: months.map(month => ({ month, lines: [...plans.get(month)!].map(([itemId, amount]) => ({ itemId, amount })), ...month <= last ? dollars.get(month) : {}, updatedAt: stamp })),
    first: [...months, ...kept.map(e => e.month)].sort()[0]!, last, skipped, dropped: [...new Set(entries.map(e => e.month))].filter(m => m > last).sort(),
  }
}

/** Bütçe dosyasından gelmiş ve sonradan değiştirilmemiş kayıt. */
export const isImportedBudget = (r: { updatedAt: number; id?: string }) => r.updatedAt > 0 && r.updatedAt % DAY === 0 && (r.id === undefined || r.id.startsWith(PREFIX))
export interface BudgetMerge { put: BudgetData; remove: { budgetItems: string[]; budgetMonths: string[]; budgetEntries: string[] }; kept: number }
/** Yeni dosya öncekinin yerine geçer; elle yazılan ve düzeltilen kayıtlar kalır. */
export function mergeBudget(file: BudgetData, now: BudgetData): BudgetMerge {
  let kept = 0
  const split = <T extends { updatedAt: number }>(theirs: T[], mine: T[], key: (r: T) => string, own: (r: T) => boolean) => {
    const incoming = new Map(theirs.map(r => [key(r), r])), remove: string[] = []
    for (const r of mine) { if (own(r)) { if (incoming.delete(key(r))) kept++ } else if (!incoming.has(key(r))) remove.push(key(r)) }
    return { put: [...incoming.values()], remove }
  }
  // Uygulamada aynı adla açılmış kalem varsa dosyadaki onunla birleşir.
  const same = new Map<string, string>()
  for (const item of file.budgetItems) { const twin = now.budgetItems.find(i => !i.id.startsWith(PREFIX) && i.kind === item.kind && slug(i.name) === slug(item.name)); if (twin) same.set(item.id, twin.id) }
  const to = (id: string) => same.get(id) ?? id
  const items = split(file.budgetItems.filter(i => !same.has(i.id)), now.budgetItems, i => i.id, i => !isImportedBudget(i))
  const months = split(file.budgetMonths.map(m => ({ ...m, lines: m.lines.map(l => ({ ...l, itemId: to(l.itemId) })) })), now.budgetMonths, m => m.month, m => !isImportedBudget({ updatedAt: m.updatedAt }))
  const entries = split(file.budgetEntries.map(e => ({ ...e, itemId: to(e.itemId) })), now.budgetEntries, e => e.id, e => !isImportedBudget(e))
  const gone = { months: new Set(months.remove), entries: new Set(entries.remove) }
  const used = new Set([...now.budgetMonths.filter(m => !gone.months.has(m.month)).flatMap(m => m.lines.map(l => l.itemId)), ...now.budgetEntries.filter(e => !gone.entries.has(e.id)).map(e => e.itemId)])
  return { put: { budgetItems: items.put, budgetMonths: months.put, budgetEntries: entries.put }, remove: { budgetItems: items.remove.filter(i => !used.has(i)), budgetMonths: months.remove, budgetEntries: entries.remove }, kept }
}

export interface Trial { hours: number; hourly: number; bonus: number; allowance: number; expense: number }
/** Saatle çalışılan bir ayın denemesi. `needed`, gideri ve istenen birikimi karşılamak için gereken saattir. */
export function trialMonth(t: Trial) {
  const income = t.hours * t.hourly + t.bonus + t.allowance, saving = income - t.expense
  return { income, saving, rate: income > 0 ? saving / income : null, needed: t.hourly > 0 ? Math.max(0, (t.expense - t.bonus - t.allowance) / t.hourly) : null }
}
