import { shiftMonth, type MonthResult } from './months'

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

export interface FlowNode { label: string; value: number; tone: 'info' | 'success' | 'danger' | 'neutral' }
/** Dönemin parası nereden geldi, nereye gitti. İki tarafın toplamı eşittir; açık varsa portföyden karşılanmış sayılır. */
export function moneyFlow(list: CashMonth[]): { sources: FlowNode[]; uses: FlowNode[]; total: number } {
  const add = (key: 'salary' | 'expenses' | 'invest' | 'cash') => list.reduce((s, m) => s + m[key], 0)
  const salary = add('salary'), expenses = add('expenses'), invest = add('invest'), cash = add('cash')
  const node = (label: string, value: number, tone: FlowNode['tone']) => value >= 0.5 ? [{ label, value, tone }] : []
  const sources = [...node('Maaş', salary, 'info'), ...node('Yatırım kazancı', invest, 'success'), ...node('Portföyden', -cash, 'danger')]
  return { sources, uses: [...node('Gider', expenses, 'neutral'), ...node('Yatırım kaybı', -invest, 'danger'), ...node('Servete eklenen', cash, 'success')], total: sources.reduce((s, n) => s + n.value, 0) }
}

export interface SavingYear {
  month: string
  /** Son 12 ayda maaştan artan ÷ maaş ve ÷ gider. */
  rate: number; cover: number
  /** Aylık ortalama gider: o günkü parayla ve son ayın parasıyla. */
  expense: number; real: number | null
  salaryTotal: number; expenseTotal: number
}
/** Her ay için önceki 12 ayın tasarrufu; arada maaşı ya da gideri yazılmamış ay varsa o pencere atlanır. */
export function savingYears(list: CashMonth[], prices: (month: string) => number | null): SavingYear[] {
  const base = list.findLast(m => prices(m.month) !== null), now = base ? prices(base.month) : null
  return list.flatMap((m, i) => {
    const year = list.slice(i - 11, i + 1)
    if (i < 11 || year[0]!.month !== shiftMonth(m.month, -11)) return []
    const salary = year.reduce((s, x) => s + x.salary, 0), expenses = year.reduce((s, x) => s + x.expenses, 0)
    if (salary <= 0 || expenses <= 0) return []
    const real = year.map(x => { const p = prices(x.month); return p && now ? x.expenses * now / p : null })
    return [{ month: m.month, rate: (salary - expenses) / salary, cover: (salary - expenses) / expenses, expense: expenses / 12, salaryTotal: salary, expenseTotal: expenses,
      real: real.every(v => v !== null) ? real.reduce((s, v) => s + v, 0) / 12 : null }]
  })
}
/** Tasarruf oranının iki yıl arasındaki değişimi: maaştan ve giderden gelen pay, yüzde puan / 100. İkisinin toplamı değişimi verir. */
export function savingChange(before: SavingYear, after: SavingYear) {
  const [i0, i1, e0, e1] = [before.salaryTotal, after.salaryTotal, before.expenseTotal, after.expenseTotal]
  return { total: after.rate - before.rate, salary: (e0 + e1) / 2 * (1 / i0 - 1 / i1), expense: -(e1 - e0) / 2 * (1 / i0 + 1 / i1) }
}

export interface Resilience { label: string; /** Bugünden başlayarak ay ay kalan para; bitince 0. */ balances: number[]; /** Paranın yetmediği ilk ayın sırası. */ emptyAt: number | null }
export interface ResilienceInput { portfolio: number; salary: number; expenses: number; months: number; /** Maaşsız geçen ay sayısı. */ without: number; /** İlk aydaki düşüş. */ shock: number; /** Her aya eklenen gider. */ extra: number }
/** Maaş kesilirse, piyasa düşerse ve ikisi birden olursa para ne kadar yeter. Getiri ve gider artışı sayılmaz. */
export function resilience(input: ResilienceInput): Resilience[] {
  const run = (label: string, cut: boolean, fall: boolean, extra: number): Resilience => {
    let balance = input.portfolio, emptyAt: number | null = null
    const balances = [balance]
    for (let i = 1; i <= input.months; i++) {
      if (i === 1 && fall) balance *= 1 - input.shock
      balance += (cut && i <= input.without ? 0 : input.salary) - input.expenses - extra
      if (balance < -1e-6 && emptyAt === null) emptyAt = i
      if (emptyAt !== null) balance = 0
      balances.push(balance)
    }
    return { label, balances, emptyAt }
  }
  return [run('Her şey aynı giderse', false, false, 0), run('Maaş kesilirse', true, false, 0), run('Piyasa düşerse', false, true, 0), run('Hepsi birlikte', true, true, input.extra)]
}

/** Giderin bir önceki aya göre artışı; aradaki ay eksikse boş. */
export const expenseGrowth = (list: CashMonth[]) => list.map((m, i) => { const before = list[i - 1]; return before && before.expenses > 0 ? m.expenses / before.expenses - 1 : null })
export interface Bucket { from: number; to: number; count: number }
/** Net marjın (maaştan artan ve yatırımdan gelen ÷ maaş) aylara dağılımı, yüzde yirmilik dilimlerde. Uçtaki dilimler açıktır. */
export function marginBuckets(list: CashMonth[]): Bucket[] {
  const margins = list.flatMap(m => m.margin ?? []), edges = [-Infinity, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8, 1, Infinity]
  return edges.slice(1).map((to, i) => ({ from: edges[i]!, to, count: margins.filter(v => v >= edges[i]! && v < to).length }))
}
