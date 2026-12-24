import type { MonthResult } from './months'

export interface MonthScore { month: string; score: number; average: number | null; label: string }

export interface ScoreInput {
  /** Yatırım getirisi, maaştan birikim, maaş, gider: dolar. */
  result: number; saving: number; salary: number; expenses: number
  close: number; previousClose: number
  /** Giderin önceki aya göre artışı; ilk ayda 0. */
  expenseGrowth: number
}

/** Hiçbir bileşen tek başına tavana ulaşamaz. */
const soft = (x: number) => { const v = Math.max(0, x); return v / (0.38 + v) }
const root = (x: number, target: number) => soft(Math.sqrt(Math.max(0, x)) / Math.sqrt(target))
const clamp = (x: number) => Math.min(1, Math.max(0, x))

/**
 * Aylık finansal skor, 0–10. Numbers'taki "Score" kolonunun (BW) aynısıdır.
 * Katsayılar kullanıcının formülüdür; burada yeniden ayarlanmaz.
 */
export function monthlyScore(i: ScoreInput): number {
  const { result, saving, salary, expenses } = i
  const cash = result + salary - expenses
  const loss = Math.max(0, -result)
  const covered = loss ? clamp(saving / loss) : 0
  const buffer = Math.max(0, 1 - Math.max(0, -cash) / Math.max(1, salary * 0.15))
  let total = 0.015
    + 0.13 * soft(salary > 0 ? cash / salary / 0.75 : 0)
    + 0.10 * soft(i.previousClose ? (i.close - i.previousClose) / i.previousClose / 0.12 : 0)
    + 0.20 * root(result, 25000)
    + 0.08 * root(saving, 20000)
    + 0.16 * root(cash, 25000)
    + 0.11 * soft(salary ? (0.7 - expenses / salary) / 0.4 : 0)
    + 0.05 * soft(salary ? saving / salary / 0.5 : 0)
    + 0.02 * soft(i.close ? salary / (i.close * 0.01) : 0)
    + 0.06 * buffer
    - 0.04 * clamp(i.expenseGrowth / 0.25)
  let floor = 0
  if (loss) {
    total += 0.06 * covered * buffer
      - 0.12 * Math.min(1, loss / Math.max(1, salary * 0.75)) * (1 - 0.3 * covered)
      - 0.06 * clamp((loss - saving) / Math.max(1, salary * 0.5))
    if (saving <= 0) floor = Math.max(0, 0.5 * (1 - loss / Math.max(1, salary)))
  }
  return Math.max(10 * clamp(total / 0.89), floor)
}

const BANDS: Array<[number, string]> = [
  [1, 'Tam zarar dönemi'], [2.5, 'Zayıf, toparlanma öncesi'], [3.5, 'Zayıf denge'], [4.5, 'Kırılgan denge'], [5.5, 'Ortalama, iyileşme başı'],
  [6.5, 'İyileşme dönemi'], [7.5, 'Sağlıklı dönem'], [8.5, 'Formda dönem'], [9.5, 'Üst düzey performans'],
]
export const scoreLabel = (score: number) => BANDS.find(([limit]) => score < limit)?.[1] ?? 'Mükemmel uyum'

/** Maaşı ve gideri yazılmış ayların skoru. */
export function monthlyScores(results: MonthResult[]): MonthScore[] {
  const list: MonthScore[] = []
  results.forEach((r, i) => {
    const { salary, expenses } = r.record
    if (salary === null || expenses === null) return
    const before = results[i - 1]?.record.expenses
    const score = monthlyScore({
      // Eski programdan gelen ayda orada yazan getiri kullanılır; geçmiş skorlar değişmez.
      result: r.record.statedReturn ?? r.result, saving: salary - expenses, salary, expenses, close: r.close, previousClose: r.open,
      expenseGrowth: before ? (expenses - before) / before : 0,
    })
    const recent = [...list.slice(-2).map(s => s.score), score]
    list.push({ month: r.month, score, label: scoreLabel(score), average: recent.length === 3 ? recent.reduce((a, b) => a + b) / 3 : null })
  })
  return list
}
