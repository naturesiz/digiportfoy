import { parseCsv } from './csv'
import { parseDate } from './importer'
import type { MonthRate } from './market'
import type { MonthResult } from './months'
import { inferFormat, parseNumber } from './numbers'
import type { ExpenseMonth, ExpenseRow } from './plans'
import type { Cell, Sheet } from './xlsx'

/** Sunucuda bir kaydın şifreli hâli 400.000 karakteri geçemez. */
const MAX_BYTES = 280_000
export const NO_CATEGORY = 'Kategorisiz'

/** Kart borcunun ödenmesi gider değildir; alışveriş zaten kendi satırında sayılmıştır. */
const isPayment = (text: string, amount: number) =>
  amount < 0 && /(ODEME\s*SUBE|ÖDEME\s*ŞUBE|OTOMAT[Iİ]K\s*TAHS[Iİ]LAT)/i.test(text)

const COLUMNS = {
  date: 'Tarih', text: 'Açıklama', amount: 'Tutar (TL)', period: 'Dönem', category: 'Kategori', card: 'Kart No', holder: 'Kart Sahibi', installment: 'Taksit',
  status: 'Durum',
} as const

export interface ExpensePlan { months: ExpenseMonth[]; rows: number; errors: string[] }

const PERIOD = /^(19|20)\d{2}-(0[1-9]|1[0-2])$/
const clean = (v: Cell | undefined) => v === null || v === undefined ? '' : String(v).trim()
const cardName = (v: Cell | undefined) => clean(v).replace(/\s+/g, '') || null

function group(rows: Array<{ period: string; row: ExpenseRow }>, errors: string[], now: number): ExpensePlan {
  const months = new Map<string, ExpenseRow[]>()
  for (const { period, row } of rows) months.set(period, [...months.get(period) ?? [], row])
  const list = [...months].sort(([a], [b]) => a < b ? -1 : 1).map(([month, r]) => ({ month, rows: r, updatedAt: now }))
  for (const m of list) if (new TextEncoder().encode(JSON.stringify(m)).length > MAX_BYTES) errors.push(`${m.month} ayında eşitlenemeyecek kadar çok satır var.`)
  if (!rows.length && !errors.length) errors.push('Dosyada harcama satırı yok.')
  return { months: list, rows: rows.length, errors }
}

/** Kart dökümü tablosu. `plannedFrom` ve sonrasındaki dönemler henüz gerçekleşmemiş taksit sayılır. */
export function readExpenseSheet(sheet: Sheet, plannedFrom: string, now: number): ExpensePlan {
  const errors: string[] = []
  const at = sheet.findIndex(r => r.some(c => clean(c) === COLUMNS.date))
  if (at < 0) return { months: [], rows: 0, errors: ['Tabloda “Tarih” sütunu bulunamadı.'] }
  const names = sheet[at]!.map(clean)
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, name]) => [k, names.indexOf(name)])) as Record<keyof typeof COLUMNS, number>
  for (const k of ['date', 'text', 'amount', 'period'] as const) if (col[k] < 0) errors.push(`“${COLUMNS[k]}” sütunu eksik.`)
  if (errors.length) return { months: [], rows: 0, errors }
  const body = sheet.slice(at + 1)
  const written = body.flatMap(r => typeof r[col.amount] === 'string' ? [clean(r[col.amount])] : [])
  const format = inferFormat(written)
  const rows = body.flatMap((r, i) => {
    if (!r.some(c => clean(c))) return []
    const line = at + 2 + i, raw = r[col.amount], day = r[col.date]
    // Excel gün sayısı: 1899-12-30'dan bu yana geçen gün.
    const date = typeof day === 'number' ? new Date(Math.round((day - 25569) * 86_400_000)).toISOString().slice(0, 10) : parseDate(clean(day).slice(0, 10))
    const amount = typeof raw === 'number' ? raw : parseNumber(clean(raw), format === 'ambiguous' ? 'tr' : format)
    const period = clean(r[col.period]).slice(0, 7), text = clean(r[col.text]).slice(0, 300)
    if (!date) errors.push(`Satır ${line}: tarih okunamadı.`)
    if (amount === null || !Number.isFinite(amount)) errors.push(`Satır ${line}: tutar okunamadı.`)
    if (!PERIOD.test(period)) errors.push(`Satır ${line}: dönem 2026-01 gibi yazılmalı.`)
    if (!date || amount === null || !Number.isFinite(amount) || !PERIOD.test(period)) return []
    const planned = col.status >= 0 && clean(r[col.status]) ? /^plan/i.test(clean(r[col.status])) : period >= plannedFrom
    const pick = (k: 'category' | 'holder' | 'installment') => (col[k] < 0 ? '' : clean(r[col[k]]).slice(0, 300)) || null
    return [{ period, row: {
      date, text, amount, category: pick('category'), card: col.card < 0 ? null : cardName(r[col.card]), holder: pick('holder'), installment: pick('installment'),
      kind: planned ? 'planned' as const : isPayment(text, amount) ? 'payment' as const : 'spend' as const,
    } }]
  })
  if (format === 'ambiguous' && written.length) errors.push('Tutarların binlik mi ondalık mı ayrıldığı anlaşılamıyor. Excel dosyasını seçmeyi dene.')
  return group(rows, errors, now)
}

/** Portfoy.html'in expenseTransactions JSON dosyası; planlanan satırlar orada işaretlidir. */
export function readExpenseJson(text: string, now: number): ExpensePlan {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return { months: [], rows: 0, errors: ['Dosya okunamadı.'] } }
  if (!Array.isArray(raw)) return { months: [], rows: 0, errors: ['Bu bir harcama dosyası değil.'] }
  const errors: string[] = []
  const rows = raw.flatMap((x: Record<string, unknown>, i) => {
    const { date, period, description, amountTl: amount } = x
    if (typeof date !== 'string' || typeof period !== 'string' || !PERIOD.test(period) || typeof amount !== 'number' || !Number.isFinite(amount)) {
      errors.push(`${i + 1}. kayıt okunamadı.`); return []
    }
    const text = typeof description === 'string' ? description.slice(0, 300) : ''
    const pick = (v: unknown) => typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : null
    const part = x.installment as { current?: number | null; total?: number | null } | null | undefined
    return [{ period, row: {
      date: date.slice(0, 10), text, amount, category: pick(x.category), card: cardName(pick(x.cardNumberMasked)), holder: pick(x.cardHolder),
      installment: part?.total && part.current ? `${part.current}/${part.total}` : null,
      kind: x.status === 'planned' ? 'planned' as const : isPayment(text, amount) ? 'payment' as const : 'spend' as const,
    } }]
  })
  return group(rows, errors, now)
}
export const readExpenseCsv = (text: string, plannedFrom: string, now: number) => readExpenseSheet(parseCsv(text), plannedFrom, now)

export interface ExpenseSummary {
  month: string
  /** İadeler düşülmüş gerçekleşen gider. */
  tl: number; usd: number | null
  refunds: number; planned: number
  /** Ay kapanışına yazılan gider, dolar. */
  recorded: number | null
}

const sum = (rows: ExpenseRow[]) => rows.reduce((s, r) => s + r.amount, 0)

/** Ay ay kart gideri; dolar karşılığı ayın ortalama kuruyladır. Yalnız planlanan taksiti olan aylar da listede kalır. */
export function expenseMonths(months: ExpenseMonth[], rates: Readonly<Record<string, MonthRate>>, results: MonthResult[]): ExpenseSummary[] {
  const recorded = new Map(results.map(r => [r.month, r.record.expenses]))
  return months.toSorted((a, b) => a.month < b.month ? -1 : 1).map(m => {
    const spent = m.rows.filter(r => r.kind === 'spend'), tl = sum(spent), rate = rates[m.month]?.average
    return {
      month: m.month, tl, usd: rate ? tl / rate : null, refunds: sum(spent.filter(r => r.amount < 0)),
      planned: sum(m.rows.filter(r => r.kind === 'planned')), recorded: recorded.get(m.month) ?? null,
    }
  })
}
export const hasSpending = (m: ExpenseMonth) => m.rows.some(r => r.kind === 'spend')

/** Verilen ayların gerçekleşen giderini bir alana göre toplar; en büyük önce. */
/** Aynı kart sahibi kimi dökümde büyük, kiminde küçük harfle yazılır; tek yazılışta birleşir. */
export const tidyHolders = (months: ExpenseMonth[]): ExpenseMonth[] => months.map(m => ({ ...m, rows: m.rows.map(r => r.holder ? { ...r, holder: tidyName(r.holder) } : r) }))
const tidyName = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr').replace(/(^|[\s-])\p{L}/gu, c => c.toLocaleUpperCase('tr'))

const INSTALMENT = /\s*(?:[\d.,]+ TL'lik işlemin )?\d+\/\d+\s*taksidi$/i
/** Bir alışverişin aylara bölünmüş taksitleri tek satırda toplanır; `parts` kaç taksidin toplandığıdır. */
export function purchases<T extends Pick<ExpenseRow, 'text' | 'date' | 'installment'> & { own: number }>(rows: T[]): Array<T & { parts: number }> {
  const list = new Map<string, T & { parts: number }>()
  rows.forEach((r, i) => {
    const written = INSTALMENT.test(r.text), part = written || r.installment !== null
    // Aynı gün aynı yerden iki ayrı taksitli alışveriş karışmasın diye toplam tutar ya da taksit sayısı da anahtardadır.
    const key = part ? [r.date, r.text.replace(/\d+\/\d+\s*taksidi$/i, ''), r.installment?.split('/')[1]].join('|') : String(i), seen = list.get(key)
    if (seen) { seen.own += r.own; seen.parts++ } else list.set(key, { ...r, text: r.text.replace(INSTALMENT, ''), parts: part ? 1 : 0 })
  })
  return [...list.values()]
}

export function expensesBy(months: ExpenseMonth[], key: 'category' | 'holder' | 'card', rates: Readonly<Record<string, MonthRate>>) {
  const groups = new Map<string, { label: string; tl: number; usd: number | null; count: number }>()
  for (const m of months) {
    const rate = rates[m.month]?.average
    for (const r of m.rows) {
      if (r.kind !== 'spend') continue
      const label = r[key] ?? (key === 'category' ? NO_CATEGORY : 'Belirtilmemiş')
      const g = groups.get(label) ?? { label, tl: 0, usd: 0, count: 0 }
      g.tl += r.amount; g.count++
      g.usd = g.usd === null || !rate ? null : g.usd + r.amount / rate
      groups.set(label, g)
    }
  }
  return [...groups.values()].sort((a, b) => b.tl - a.tl)
}
