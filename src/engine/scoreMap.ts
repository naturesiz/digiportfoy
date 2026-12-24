import { expenseGrowth, TARGETS, type CashMonth } from './cashflow'
import { shiftMonth, type MonthResult } from './months'
import type { MonthScore } from './score'
import { V6, type V6Score } from './scoreV6'

export interface ScoreMonth {
  month: string; old: MonthScore | null; v6: V6Score | null; cash: CashMonth | null
  /** Portföyün katkılar dahil ve katkılar hariç aylık değişimi. */
  growth: number | null; gain: number | null
  /** Giderin önceki aya göre artışı. */
  expense: number | null
}
/** Her ayın iki skoru, büyümesi ve getirisi. Oranlar dolar bazındadır. */
export function scoreMonths(results: MonthResult[], cash: CashMonth[], old: MonthScore[], v6: V6Score[]): ScoreMonth[] {
  const find = <T extends { month: string }>(list: T[]) => { const map = new Map(list.map(x => [x.month, x])); return (m: string) => map.get(m) ?? null }
  const rise = expenseGrowth(cash), at = new Map(cash.map((m, i) => [m.month, i]))
  const c = find(cash), o = find(old), v = find(v6)
  return results.map(r => ({
    month: r.month, old: o(r.month), v6: v(r.month), cash: c(r.month),
    growth: r.open > 0 ? r.close / r.open - 1 : null, gain: r.open > 0 ? (r.record.statedReturn ?? r.result) / r.open : null,
    expense: rise[at.get(r.month) ?? -1] ?? null,
  }))
}

const tone = (value: number, target: number, scale: number) => Math.max(-1, Math.min(1, (value - target) / scale))
export const scoreTone = (score: number) => tone(score, 5, 3.5)

export interface Measure { key: string; label: string; digits: number; percent: boolean; value: (m: ScoreMonth) => number | null; tone: (v: number) => number }
/** Numbers'taki renkli Skor tablosunun sütunları. Renk, "Hedeflerin neresindesin?" kartındaki hedefe göredir; hedefin kendisi renksizdir. */
export const MEASURES: Measure[] = [
  { key: 'score', label: 'Skor', digits: 1, percent: false, value: m => m.old?.score ?? null, tone: scoreTone },
  { key: 'total', label: 'Toplam tasarruf', digits: 0, percent: true, value: m => m.cash?.totalRate ?? null, tone: v => tone(v, TARGETS.totalSaving, 0.45) },
  { key: 'saving', label: 'Maaştan tasarruf', digits: 0, percent: true, value: m => m.cash?.savingRate ?? null, tone: v => tone(v, TARGETS.saving, 0.35) },
  { key: 'margin', label: 'Net marj', digits: 0, percent: true, value: m => m.cash?.margin ?? null, tone: v => tone(v, TARGETS.margin, 0.6) },
  { key: 'portfolio', label: 'Portföy büyümesi', digits: 1, percent: true, value: m => m.growth, tone: v => tone(v, TARGETS.portfolio, 0.05) },
  { key: 'gain', label: 'Yatırım getirisi', digits: 1, percent: true, value: m => m.gain, tone: v => tone(v, TARGETS.growth, 0.035) },
  { key: 'expense', label: 'Gider artışı', digits: 0, percent: true, value: m => m.expense, tone: v => -tone(v, TARGETS.expenseGrowth, 0.4) },
]

/** v6 eksenlerinin 0–1 arası değeri; 0,5 tam hedeftir. */
export const axes = (s: V6Score) => ({
  saving: s.parts.saving / (10 * V6.saving.weight), invest: s.parts.invest / (10 * V6.invest.weight), expense: s.parts.expense / (10 * V6.expense.weight),
})

/** Portföyün ilk açılıştan bu yana, katkılar dahil büyümesi. */
export function totalGrowth(results: MonthResult[]) {
  const first = results.find(r => r.open > 0)?.open
  return first ? results.flatMap(r => r.open > 0 ? [{ month: r.month, value: r.close / first - 1 }] : []) : []
}

/** Portföy, son 12 ayın giderini kaç yıl karşılar. Getiri sayılmaz; 12 ardışık ay birikmeden başlamaz. */
export function runwayMonths(results: MonthResult[], cash: CashMonth[]) {
  const close = new Map(results.map(r => [r.month, r.close]))
  return cash.flatMap((m, i) => {
    const year = cash.slice(Math.max(0, i - 11), i + 1), spent = year.reduce((s, x) => s + x.expenses, 0)
    return year.length === 12 && year[0]!.month === shiftMonth(m.month, -11) && spent > 0 ? [{ month: m.month, value: close.get(m.month)! / spent }] : []
  })
}
