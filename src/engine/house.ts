import { balanceAfter, monthlyRate, payment } from './finance'
import { shiftMonth } from './months'
import type { HousePlan } from './plans'

export interface HouseStart { month: string; portfolio: number; usdTry: number; salary: number | null; until: string | null }
export type CheckId = 'down' | 'buffer' | 'shock' | 'pressure' | 'burden'
export interface HouseMonth {
  month: string; index: number
  portfolio: number; afterDown: number; afterShock: number
  /** TL sabit taksitin ilk ay ve ilk 36 ay ortalaması dolar karşılığı. */
  payment: number; pressure: number; burden: number | null
  checks: Array<{ id: CheckId; ok: boolean | null }>
  /** Maaş oranı dışındaki koşulların hepsi sağlanıyor. */
  fits: boolean
}
export interface HousePlanResult {
  today: HouseMonth
  first: HouseMonth | null
  /** İlk uygun ay yoksa en çok koşulu sağlayan ilk ay. */
  nearest: HouseMonth
  end: { month: string; without: number; withHouse: number; equity: number } | null
}

/**
 * Ev kaç ay sonra alınabilir? Tutarlar o ayın dolarıdır. Taksit alım ayının tahmini kuruyla TL'ye sabitlenir;
 * kur arttıkça dolar karşılığı düşer. Kira yılda bir artar.
 */
export function housePlan(plan: HousePlan, start: HouseStart): HousePlanResult | null {
  const horizon = start.until && start.until > start.month
    ? Math.min(600, (Number(start.until.slice(0, 4)) - Number(start.month.slice(0, 4))) * 12 + Number(start.until.slice(5)) - Number(start.month.slice(5))) : 240
  const growth = monthlyRate(plan.portfolioReturn)
  const fx = (i: number) => start.usdTry * (1 + plan.fxGrowth) ** (i / 12)
  const rent = (i: number) => plan.rentTl * (1 + plan.rentGrowth) ** Math.floor(i / 12) / fx(i)
  const instalment = (bought: number, i: number) =>
    i < bought || i >= bought + plan.loanMonths ? 0 : payment(plan.loan * fx(bought), plan.loanRate, plan.loanMonths) / fx(i)
  const portfolio = [start.portfolio]
  for (let i = 1; i <= horizon; i++) portfolio.push(portfolio[i - 1]! * (1 + growth) + plan.contribution)

  const at = (i: number): HouseMonth => {
    const value = portfolio[i]!, afterDown = value - plan.downPayment, afterShock = value * (1 - plan.shock) - plan.downPayment
    const until = Math.min(i + 36, horizon + 1)
    let extra = 0
    for (let m = i; m < until; m++) extra += instalment(i, m) - rent(m)
    const pressure = extra / (until - i), first = instalment(i, i)
    const burden = start.salary && start.salary > 0 ? first / start.salary : null
    const checks: HouseMonth['checks'] = [
      { id: 'down', ok: afterDown >= 0 }, { id: 'buffer', ok: afterDown >= plan.buffer },
      { id: 'shock', ok: afterShock >= plan.buffer }, { id: 'pressure', ok: pressure <= plan.pressureLimit },
      { id: 'burden', ok: burden === null ? null : burden <= plan.burdenLimit },
    ]
    return { month: shiftMonth(start.month, i), index: i, portfolio: value, afterDown, afterShock, payment: first, pressure, burden, checks, fits: checks.every(c => c.id === 'burden' || c.ok) }
  }
  const all = portfolio.map((_, i) => at(i))
  const first = all.find(m => m.fits) ?? null
  const score = (m: HouseMonth) => m.checks.filter(c => c.id !== 'burden' && c.ok).length
  const nearest = first ?? all.reduce((best, m) => score(m) > score(best) ? m : best)

  let end: HousePlanResult['end'] = null
  if (first && start.until && start.until > start.month) {
    const n = first.index
    let flows = 0
    for (let m = n; m < horizon; m++) flows += (rent(m) - instalment(n, m)) * (1 + growth) ** (horizon - 1 - m)
    const without = portfolio.at(-1)!
    const debt = balanceAfter(plan.loan * fx(n), plan.loanRate, plan.loanMonths, horizon - n) / fx(horizon)
    end = {
      month: start.until, without, withHouse: without - plan.downPayment * (1 + growth) ** (horizon - n) + flows,
      equity: Math.max(0, plan.homeValue * (1 + plan.homeGrowth) ** ((horizon - n) / 12) - debt),
    }
  }
  return { today: all[0]!, first, nearest, end }
}
