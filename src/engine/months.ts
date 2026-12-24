import { PROPERTY, type Account, type Month, type MonthRow, type Transaction } from './types'

export interface RowResult extends MonthRow { opening: number; result: number }
export interface MonthResult {
  month: string
  record: Month
  /** Mülk dahil bütün hesaplar. Aşağıdaki toplamlar mülkü saymaz. */
  rows: RowResult[]
  property: number
  open: number
  contribution: number
  withdrawal: number
  close: number
  /** Kapanış − açılış − dışarıdan net katkı. */
  result: number
  /** Getiri ÷ (açılış + net katkı). Portfoy.html'deki tanımla aynıdır. */
  rate: number | null
  /** Katkıdan arındırılmış bileşik endeks; başlangıç 1. */
  index: number
  drawdown: number
  /** Eski programdaki getiriden fark; kayıt yoksa null. */
  gap: number | null
  issues: string[]
}

export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const n = y * 12 + m - 1 + by
  return `${Math.floor(n / 12)}-${String(n % 12 + 1).padStart(2, '0')}`
}

export function rowResult(row: MonthRow, opening: number): RowResult {
  return { ...row, opening, result: row.close - opening - row.contribution + row.withdrawal - row.transfer }
}

export const propertyIds = (accounts: Account[]) => new Set(accounts.filter(a => a.assetClass === PROPERTY).map(a => a.id))

/** `excluded` hesaplar (mülk) toplama girmez; onlarla yapılan transfer portföy için katkı ya da çekimdir. */
export function computeMonths(months: Month[], excluded: ReadonlySet<string> = new Set()): MonthResult[] {
  let previous: MonthResult | undefined
  let peak = 1
  return [...months].sort((a, b) => a.month.localeCompare(b.month)).map(record => {
    const issues: string[] = []
    const closes = new Map(previous?.rows.map(r => [r.accountId, r.close]))
    // Mülk toplama girmediği için sonradan da açılış değeriyle eklenebilir; diğer hesaplar sıfırdan başlar.
    const rows = record.rows.map(r => rowResult(r, closes.get(r.accountId) ?? (previous && !excluded.has(r.accountId) ? 0 : r.open ?? 0)))
    for (const [accountId, close] of closes) {
      if (rows.some(r => r.accountId === accountId) || Math.abs(close) < 0.005) continue
      // Yazılmamış hesap yok olmuş sayılırsa sahte zarar oluşur; önceki değeri taşınır.
      rows.push({ accountId, open: null, contribution: 0, withdrawal: 0, transfer: 0, close, opening: close, result: 0 })
      issues.push('Bir hesabın ay sonu değeri yazılmamış; önceki değeri taşındı')
    }
    if (previous && shiftMonth(previous.month, 1) !== record.month) {
      issues.push(`Önceki kayıt ${previous.month}; aradaki aylar eksik`)
    }
    const sum = (key: 'opening' | 'contribution' | 'withdrawal' | 'close' | 'result') => counted.reduce((total, r) => total + r[key], 0)
    const counted = rows.filter(r => !excluded.has(r.accountId))
    const crossing = counted.reduce((total, r) => total + r.transfer, 0)
    const open = sum('opening')
    const contribution = sum('contribution') + Math.max(crossing, 0), withdrawal = sum('withdrawal') + Math.max(-crossing, 0)
    const result = sum('result')
    const base = open + contribution - withdrawal
    const rate = base > 0 ? result / base : null
    const index = (previous?.index ?? 1) * (1 + (rate ?? 0))
    peak = Math.max(peak, index)
    const gap = record.statedReturn === null ? null : result - record.statedReturn
    return previous = {
      month: record.month, record, rows, open,
      property: rows.reduce((total, r) => total + (excluded.has(r.accountId) ? r.close : 0), 0), contribution, withdrawal, close: sum('close'),
      result, rate, index, drawdown: index / peak - 1, gap, issues,
    }
  })
}

export function yearly(results: MonthResult[]) {
  const years = new Map<string, MonthResult[]>()
  for (const r of results) {
    const year = r.month.slice(0, 4)
    years.set(year, [...years.get(year) ?? [], r])
  }
  return [...years].map(([year, list]) => ({
    year, months: list.length, open: list[0]!.open, close: list.at(-1)!.close,
    net: list.reduce((sum, r) => sum + r.contribution - r.withdrawal, 0),
    result: list.reduce((sum, r) => sum + r.result, 0),
    rate: list.reduce((product, r) => product * (1 + (r.rate ?? 0)), 1) - 1,
  }))
}

/** Hesapların sınıfına göre ay sonu değeri, ayın ve yılın kârı. */
export function classResults(results: MonthResult[], accounts: Account[]) {
  const last = results.at(-1)
  if (!last) return []
  const classOf = new Map(accounts.map(a => [a.id, a.assetClass]))
  const classes = new Map<string, { assetClass: string; close: number; month: number; year: number; yearRate: number | null }>()
  for (const r of results) {
    if (r.month.slice(0, 4) !== last.month.slice(0, 4)) continue
    const bases = new Map<string, { base: number; result: number }>()
    for (const row of r.rows) {
      const assetClass = classOf.get(row.accountId) ?? 'Diğer'
      const c = classes.get(assetClass) ?? { assetClass, close: 0, month: 0, year: 0, yearRate: 0 }
      const b = bases.get(assetClass) ?? { base: 0, result: 0 }
      b.base += row.opening + row.contribution - row.withdrawal + row.transfer
      b.result += row.result
      bases.set(assetClass, b)
      c.year += row.result
      if (r === last) { c.close += row.close; c.month += row.result }
      classes.set(assetClass, c)
    }
    for (const [name, b] of bases) {
      const c = classes.get(name)!
      if (b.base <= 0 && Math.abs(b.result) < 0.005) continue
      c.yearRate = c.yearRate === null || b.base <= 0 ? null : (1 + c.yearRate) * (1 + b.result / b.base) - 1
    }
  }
  return [...classes.values()].filter(c => [c.close, c.month, c.year].some(v => Math.abs(v) >= 0.005))
    .map(c => ({ ...c, share: c.assetClass === PROPERTY || !last.close ? null : c.close / last.close }))
    .sort((a, b) => Number(a.share === null) - Number(b.share === null) || b.close - a.close)
}

/** Portföyün TL'ye bağlı payı; değeri olan bir hesabın payı yazılmamışsa null. */
export function tlShare(result: MonthResult, accounts: Account[]): number | null {
  const byId = new Map(accounts.map(a => [a.id, a]))
  let tl = 0
  for (const row of result.rows) {
    const a = byId.get(row.accountId)
    if (!row.close || a?.assetClass === PROPERTY) continue
    if (!a || a.tlShare === null) return null
    tl += row.close * a.tlShare
  }
  return result.close > 0 ? tl / result.close : null
}

/** Portföyün TL, döviz ve emtia payları. Emtia sınıfının TL'ye bağlı olmayan kısmı emtiadır; payı yazılmamış hesap varsa null. */
export function currencySplit(result: MonthResult, accounts: Account[]): { tl: number; foreign: number; commodity: number } | null {
  const tl = tlShare(result, accounts), byId = new Map(accounts.map(a => [a.id, a]))
  if (tl === null) return null
  const commodity = result.rows.reduce((s, r) => { const a = byId.get(r.accountId); return a?.assetClass === 'Emtia' ? s + r.close * (1 - (a.tlShare ?? 0)) : s }, 0) / result.close
  return { tl, foreign: 1 - tl - commodity, commodity }
}

/** İşlem defterindeki nakit hareketlerinden ay kapanışının katkı ve transfer önerisi. */
export function flowsFor(month: string, transactions: Transaction[]) {
  const flows = new Map<string, { contribution: number; withdrawal: number; transfer: number }>()
  const at = (id: string) => {
    let f = flows.get(id)
    if (!f) flows.set(id, f = { contribution: 0, withdrawal: 0, transfer: 0 })
    return f
  }
  for (const t of transactions) {
    if (!t.date.startsWith(month)) continue
    const amount = t.quantity * t.price / t.fx
    if (t.type === 'deposit') at(t.accountId).contribution += amount
    if (t.type === 'withdraw') at(t.accountId).withdrawal += amount
    if (t.type === 'transfer') {
      at(t.accountId).transfer -= amount
      at(t.toAccountId!).transfer += amount
    }
  }
  return flows
}
