import type { MonthResult } from './months'

/** Numbers'taki Score sayfasının hedefleri. */
export const TARGETS = { totalSaving: 0.45, saving: 0.30, growth: 0.01, portfolio: 0.02, margin: 0.50, expenseGrowth: 0.0025, expenseShare: 0.42 } as const

export type CashStatus = 'Açık' | 'İki kaynaklı fazla' | 'Maaş kaynaklı fazla' | 'Yatırım kaynaklı fazla'
export interface CashMonth {
  month: string; salary: number; expenses: number
  /** Maaştan artan, yatırımdan gelen ve ikisinin toplamı. */
  saving: number; invest: number; cash: number
  savingRate: number | null; totalRate: number | null; margin: number | null
  status: CashStatus
  /** Son altı ayın ortalama gideri; altı ay birikmeden null. */
  average: number | null
  totalSaved: number; totalSpent: number
}

const ratio = (a: number, b: number) => b > 0 ? a / b : null

/** Maaşı ve gideri yazılmış ayların nakit akışı. */
export function cashMonths(results: MonthResult[]): CashMonth[] {
  const list: CashMonth[] = []
  for (const r of results) {
    const { salary, expenses } = r.record
    if (salary === null || expenses === null) continue
    const invest = r.record.statedReturn ?? r.result, saving = salary - expenses, cash = saving + invest
    const recent = [...list.slice(-5).map(m => m.expenses), expenses], before = list.at(-1)
    list.push({
      month: r.month, salary, expenses, saving, invest, cash,
      savingRate: ratio(saving, salary), totalRate: ratio(cash, salary + invest), margin: ratio(cash, salary),
      status: cash < 0 ? 'Açık' : saving > 0 && invest > 0 ? 'İki kaynaklı fazla' : saving > 0 ? 'Maaş kaynaklı fazla' : 'Yatırım kaynaklı fazla',
      average: recent.length === 6 ? recent.reduce((a, b) => a + b) / 6 : null,
      totalSaved: (before?.totalSaved ?? 0) + saving, totalSpent: (before?.totalSpent ?? 0) + expenses,
    })
  }
  return list
}

export interface CashSummary {
  savingRate: number | null; totalRate: number | null; margin: number | null
  /** Yatırımın ve katkılar dahil portföyün aylık ortalama artışı. */
  growth: number | null; portfolio: number | null
  /** Altı aylık ortalama giderin aylık artışı. */
  expenseGrowth: number | null
  salary: number; expenses: number; cash: number
}
const perMonth = (product: number, months: number) => months > 0 && product > 0 ? product ** (1 / months) - 1 : null

/**
 * Dönemin tamamına ait oranlar: önce tutarlar toplanır, sonra bölünür. Ay oranlarının düz ortalaması
 * küçük ve büyük ayı eşit sayar; artışların düz ortalaması da inip çıkan gideri artıyormuş gibi gösterir.
 */
export function cashSummary(list: CashMonth[], results: MonthResult[]): CashSummary | null {
  if (!list.length) return null
  const add = (key: 'salary' | 'expenses' | 'saving' | 'invest' | 'cash') => list.reduce((s, m) => s + m[key], 0)
  const salary = add('salary'), months = new Set(list.map(m => m.month)), own = results.filter(r => months.has(r.month))
  const averages = list.filter(m => m.average !== null), first = averages[0]?.average, last = averages.at(-1)?.average
  return {
    salary, expenses: add('expenses'), cash: add('cash'),
    savingRate: ratio(add('saving'), salary), totalRate: ratio(add('cash'), salary + add('invest')), margin: ratio(add('cash'), salary),
    growth: own.some(r => r.rate === null) ? null : perMonth(own.reduce((p, r) => p * (1 + r.rate!), 1), own.length),
    portfolio: own[0]!.open > 0 ? perMonth(own.reduce((p, r) => p * (r.open > 0 ? r.close / r.open : 1), 1), own.length) : null,
    expenseGrowth: first && last ? perMonth(last / first, averages.length - 1) : null,
  }
}
/** Son `size` kaydın ortalaması; dolmadan null. */
export const moving = (values: number[], size: number) => values.map((_, i) => i < size - 1 ? null : values.slice(i - size + 1, i + 1).reduce((a, b) => a + b) / size)
