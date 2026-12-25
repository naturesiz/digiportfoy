import type { CpiLookup } from './cpi'
import { monthsBetween, payment } from './finance'
import type { MonthRate } from './market'
import { shiftMonth } from './months'
import type { Loan } from './plans'

export interface Instalment { n: number; month: string; interest: number; principal: number; balance: number; paid: boolean }
export interface LoanCost { received: number; paid: number; left: number; /** Alınan − ödenen − kalan borç; artı ise kredi kazandırmış. */ gain: number }
/** Gelecek ayların kuru bilinmez; dolar yılda bu kadar artar sayılır. */
export const DOLLAR_RISE = 0.25
export const projectedRate = (usdTry: number, now: string, month: string) => usdTry * (1 + DOLLAR_RISE) ** (Math.max(0, monthsBetween(now, month)) / 12)

/** Kredinin bütün ömrü: alınan ve ödenecek toplam, her tutar kendi ayının kuruyla. `rate` hep 1 ise TL. */
export function lifetimeCost(loan: Loan, rate: (month: string) => number | null): LoanCost | null {
  const amount = payment(loan.principal, loan.monthlyRate, loan.months), first = rate(loan.month)
  let paid = 0
  for (let n = 1; n <= loan.months; n++) { const r = rate(shiftMonth(loan.month, n)); if (!r) return null; paid += amount / r }
  return first ? { received: loan.principal / first, paid, left: 0, gain: loan.principal / first - paid } : null
}

export interface LoanResult {
  /** Kredi çekildi mi; ileri tarihli kredide daha borç yoktur. */
  drawn: boolean
  payment: number; totalInterest: number
  rows: Instalment[]
  paidCount: number; paidTl: number; /** Erken kapatırken bir kerede ödenen borç ve kapatıldığı ay. */ payoff: number; closed: string | null; paidInterest: number; balance: number; endMonth: string
  usdTry: number | null
  /** Bugün kapatılsa: her tutar kendi ayının kuruyla. */
  usd: LoanCost | null
  /** Aynı hesap, ABD enflasyonu düşülmüş; kredinin çekildiği ayın doları. */
  realUsd: LoanCost | null
  /** Aynı hesap gram altınla: alınan parayla o ay altın alınsaydı, taksitler altın satılarak ödenseydi. */
  gold: LoanCost | null
  /** TL olarak, TÜFE'yle bugüne taşınmış; bugünün lirası. */
  realTl: LoanCost | null
}

/** Ayın taksiti, TL; o ay taksit yoksa 0. */
export function instalmentAt(loan: Loan, month: string) {
  const n = monthsBetween(loan.month, month)
  return n >= 1 && n <= loan.months && (!loan.closed || month <= loan.closed) ? payment(loan.principal, loan.monthlyRate, loan.months) : 0
}

export interface LoanMarket { rates: Readonly<Record<string, MonthRate>>; usdTry: number | null; usCpi: CpiLookup; trCpi: CpiLookup; /** Bir gram altın, dolar; son aydan sonrası için son bilinen fiyat. */ goldUsd?: (month: string) => number | null }

export function loanResult(loan: Loan, currentMonth: string, market: LoanMarket): LoanResult {
  const amount = payment(loan.principal, loan.monthlyRate, loan.months)
  const closed = loan.closed && loan.closed <= currentMonth && monthsBetween(loan.month, loan.closed) < loan.months ? loan.closed : null
  const paidCount = Math.min(loan.months, Math.max(0, monthsBetween(loan.month, closed ?? currentMonth)))
  const rows: Instalment[] = []
  let balance = loan.principal
  for (let n = 1; n <= loan.months; n++) {
    const interest = balance * loan.monthlyRate, principal = amount - interest
    balance = n === loan.months ? 0 : balance - principal
    rows.push({ n, month: shiftMonth(loan.month, n), interest, principal, balance, paid: n <= paidCount })
  }
  const paid = rows.slice(0, paidCount), due = paid.at(-1)?.balance ?? loan.principal
  const drawn = loan.month <= currentMonth, payoff = closed ? due : 0, left = drawn ? due - payoff : 0
  const usdTry = loan.usdTry ?? market.rates[loan.month]?.average ?? (loan.month === currentMonth ? market.usdTry : null)
  // Bitmemiş ayın ortalaması yoktur; o ay için eldeki son kur kullanılır.
  const lastRate = Object.keys(market.rates).sort().at(-1) ?? ''
  const rate = (month: string) => market.rates[month]?.average ?? (month > lastRate ? market.usdTry : null)
  /** Her tutarı kendi ayının değerine böler; biri bilinmiyorsa sonuç yoktur. */
  const cost = (first: number | null | undefined, unit: (month: string) => number | null | undefined, now: number | null | undefined): LoanCost | null => {
    const units = paid.map(r => unit(r.month))
    if (!first || !now || units.some(u => !u)) return null
    const received = loan.principal * first, total = units.reduce<number>((s, u) => s + amount * u!, 0) + payoff * (units.at(-1) ?? 0), rest = left * now
    return { received, paid: total, left: rest, gain: received - total - rest }
  }
  const cpiOf = (lookup: CpiLookup) => {
    let last = currentMonth
    for (let i = 0; i < 6 && !lookup(last); i++) last = shiftMonth(last, -1)
    return (month: string) => lookup(month > last ? last : month)?.value ?? null
  }
  const us = cpiOf(market.usCpi), tr = cpiOf(market.trCpi), today = tr(currentMonth), start = us(loan.month)
  const real = (month: string) => { const r = rate(month), c = us(month); return r && c && start ? start / c / r : null }
  const lira = (month: string) => { const c = tr(month); return c && today ? today / c : null }
  const grams = (month: string, own: number | null) => { const price = market.goldUsd?.(month); return price && own ? 1 / price / own : null }
  return {
    drawn, payment: amount, totalInterest: amount * loan.months - loan.principal, rows, paidCount, paidTl: amount * paidCount + payoff, payoff, closed,
    paidInterest: paid.reduce((s, r) => s + r.interest, 0), balance: left, endMonth: closed ?? shiftMonth(loan.month, loan.months), usdTry,
    usd: cost(usdTry && 1 / usdTry, m => { const r = rate(m); return r && 1 / r }, market.usdTry && 1 / market.usdTry),
    realUsd: cost(usdTry && 1 / usdTry, real, market.usdTry && us(currentMonth) && start ? start / us(currentMonth)! / market.usdTry : null),
    gold: cost(grams(loan.month, usdTry), m => grams(m, rate(m)), grams(currentMonth, market.usdTry)),
    realTl: cost(lira(loan.month), lira, 1),
  }
}

export interface LoanValue { /** Taksitlerin, kredinin çekildiği günkü değeri, TL. */ value: number; /** Alınan − değeri; artı ise kredi kazandırır. */ gain: number; /** Kredinin yıllık bileşik faizi: enflasyon bunun üstündeyse kredi kazandırır. */ yearly: number }
/** Net bugünkü değer: her taksit, para yılda `rate` kadar değer kaybettiği için o kadar küçültülür. */
export function presentValue(loan: Loan, rate: number): LoanValue {
  const amount = payment(loan.principal, loan.monthlyRate, loan.months), end = loan.closed ? Math.max(0, Math.min(loan.months, monthsBetween(loan.month, loan.closed))) : loan.months
  const shrink = (n: number) => (1 + rate) ** (-n / 12)
  let value = 0, balance = loan.principal
  for (let n = 1; n <= end; n++) { value += amount * shrink(n); balance -= amount - balance * loan.monthlyRate }
  if (end < loan.months) value += balance * shrink(end)
  return { value, gain: loan.principal - value, yearly: (1 + loan.monthlyRate) ** 12 - 1 }
}
