import { balanceAfter, monthlyRate, monthsBetween, payment } from './finance'
import { shiftMonth } from './months'
import type { HousePlan } from './plans'

export interface HouseStart {
  month: string; portfolio: number; usdTry: number; salary: number | null; until: string | null
  /** Aya göre katkı; verilmezse plandaki sabit katkı kullanılır. */
  contributionAt?: (month: string) => number
}
export type CheckId = 'down' | 'buffer' | 'shock' | 'pressure' | 'burden'
export interface HouseMonth {
  month: string; index: number
  portfolio: number; afterDown: number; afterShock: number
  /** TL sabit taksitin ilk ay, üçüncü yıl sonu ve ilk 36 ay ortalaması dolar karşılığı. */
  payment: number; paymentLater: number; pressure: number; burden: number | null
  checks: Array<{ id: CheckId; ok: boolean | null }>
  /** Maaş oranı dışındaki koşulların hepsi sağlanıyor. */
  fits: boolean
}
export interface HouseEnd {
  month: string; without: number; withHouse: number; equity: number
  homeValue: number; debt: number
  /** Alımdan sonra portföyün indiği en düşük tutar ve ayı. */
  lowest: number; lowestMonth: string
}
export type StrategyId = 'today' | 'first' | 'best' | 'safe'
export interface HouseResult {
  /** Ay ay, bugünden hesabın sonuna. */
  months: HouseMonth[]
  today: HouseMonth
  first: HouseMonth | null
  /** İlk uygun ay yoksa en çok koşulu sağlayan ilk ay. */
  nearest: HouseMonth
  /** Koşulları sağlayan aylar içinde puanı en yüksek olan. */
  best: HouseMonth | null
  /** Emekliliğe yakın, daha kalın yastıkla alınan ilk ay. */
  safe: HouseMonth | null
  end: HouseEnd | null
  outcome: (index: number) => HouseEnd
}

/** Ay sırasına göre kur, kira ve taksit. */
export function houseFlows(plan: HousePlan, start: HouseStart) {
  const fx = (i: number) => start.usdTry * (1 + plan.fxGrowth) ** (i / 12)
  const rentTl = (i: number) => plan.rentTl * (1 + plan.rentGrowth) ** Math.floor(i / 12)
  const instalmentTl = (bought: number, i: number) => i < bought || i >= bought + plan.loanMonths ? 0 : payment(plan.loan * fx(bought), plan.loanRate, plan.loanMonths)
  return { fx, rentTl, instalmentTl, rent: (i: number) => rentTl(i) / fx(i), instalment: (bought: number, i: number) => instalmentTl(bought, i) / fx(i) }
}
const DEFAULT_HORIZON = 240
const horizonOf = (start: HouseStart) => start.until && start.until > start.month ? Math.min(600, monthsBetween(start.month, start.until)) : DEFAULT_HORIZON

/** İlk üç yılda taksitin kiradan aylık ortalama fazlası. */
function averagePressure(plan: HousePlan, start: HouseStart, bought: number, until: number) {
  const { rent, instalment } = houseFlows(plan, start)
  let extra = 0
  for (let m = bought; m < until; m++) extra += instalment(bought, m) - rent(m)
  return extra / (until - bought)
}

/**
 * Ev kaç ay sonra alınabilir? Tutarlar o ayın dolarıdır. Taksit alım ayının tahmini kuruyla TL'ye sabitlenir;
 * kur arttıkça dolar karşılığı düşer. Kira yılda bir artar. Katkının kiradan sonra kalan para olduğu varsayılır:
 * ev alınınca kira portföye kalır, taksit portföyden çıkar.
 */
export function housePlan(plan: HousePlan, start: HouseStart): HouseResult {
  const horizon = horizonOf(start), growth = monthlyRate(plan.portfolioReturn)
  const { fx, rent, instalment } = houseFlows(plan, start)
  const contribution = (i: number) => start.contributionAt?.(shiftMonth(start.month, i)) ?? plan.contribution
  const portfolio = [start.portfolio]
  for (let i = 1; i <= horizon; i++) portfolio.push(portfolio[i - 1]! * (1 + growth) + contribution(i))

  const at = (i: number): HouseMonth => {
    const value = portfolio[i]!, afterDown = value - plan.downPayment, afterShock = value * (1 - plan.shock) - plan.downPayment
    const pressure = averagePressure(plan, start, i, Math.min(i + 36, horizon + 1)), first = instalment(i, i)
    const burden = start.salary && start.salary > 0 ? first / start.salary : null
    const checks: HouseMonth['checks'] = [
      { id: 'down', ok: afterDown >= 0 }, { id: 'buffer', ok: afterDown >= plan.buffer },
      { id: 'shock', ok: afterShock >= plan.buffer }, { id: 'pressure', ok: pressure <= plan.pressureLimit },
      { id: 'burden', ok: burden === null ? null : burden <= plan.burdenLimit },
    ]
    return {
      month: shiftMonth(start.month, i), index: i, portfolio: value, afterDown, afterShock, payment: first, paymentLater: instalment(i, i + 35),
      pressure, burden, checks, fits: checks.every(c => c.id === 'burden' || c.ok),
    }
  }
  const all = portfolio.map((_, i) => at(i))
  const first = all.find(m => m.fits) ?? null
  const passed = (m: HouseMonth) => m.checks.filter(c => c.id !== 'burden' && c.ok).length
  const nearest = first ?? all.reduce((best, m) => passed(m) > passed(best) ? m : best)

  const lateFrom = Math.max(first?.index ?? Infinity, Math.floor(horizon / 2))
  const safe = all.find(m => m.index >= lateFrom && m.afterDown >= plan.buffer * 1.5 && m.afterShock >= plan.buffer && m.pressure <= plan.pressureLimit * 1.3) ?? null

  const outcome = (n: number): HouseEnd => {
    let value = portfolio[n]! - plan.downPayment, lowest = value, low = n
    for (let m = n; m < horizon; m++) {
      value = value * (1 + growth) + contribution(m + 1) + (rent(m) - instalment(n, m))
      if (value < lowest) { lowest = value; low = m + 1 }
    }
    const homeValue = plan.homeValue * (1 + plan.homeGrowth) ** ((horizon - n) / 12)
    const debt = balanceAfter(plan.loan * fx(n), plan.loanRate, plan.loanMonths, horizon - n) / fx(horizon)
    return { month: shiftMonth(start.month, horizon), without: portfolio.at(-1)!, withHouse: value, equity: Math.max(0, homeValue - debt), homeValue, debt, lowest, lowestMonth: shiftMonth(start.month, low) }
  }
  // En dengeli ay: sondaki toplam varlık ve kalan para %30'ar, düşüşe dayanıklılık %25, taksit yükü %15.
  const fitting = all.filter(m => m.fits).map(m => { const e = outcome(m.index); return { m, wealth: e.withHouse + e.equity } })
  const low = Math.min(...fitting.map(f => f.wealth)), span = Math.max(...fitting.map(f => f.wealth)) - low
  const cushion = (v: number) => Math.min(1, Math.max(0, v) / Math.max(1, plan.buffer * 2))
  const scored = fitting.map(({ m, wealth }) => ({ m, score: 0.3 * (span > 0 ? (wealth - low) / span : 1) + 0.3 * cushion(m.afterDown) + 0.25 * cushion(m.afterShock)
    + 0.15 * (1 - Math.min(1, Math.max(0, m.pressure) / Math.max(1, plan.pressureLimit))) }))
  const best = scored.reduce<typeof scored[number] | null>((top, s) => !top || s.score > top.score + 1e-9 ? s : top, null)?.m ?? null
  return { months: all, today: all[0]!, first, nearest, best, safe, outcome, end: first && start.until && start.until > start.month ? outcome(first.index) : null }
}

export interface HouseYear { month: string; with: number; equity: number; without: number }
/** `bought` ayında alınırsa ve hiç alınmazsa, yıl yıl. `with` yatırımda kalan para, `equity` evin borçsuz değeridir. */
export function housePath(plan: HousePlan, start: HouseStart, bought: number): HouseYear[] {
  const horizon = horizonOf(start), growth = monthlyRate(plan.portfolioReturn), { fx, rent, instalment } = houseFlows(plan, start)
  const list: HouseYear[] = []
  let without = start.portfolio, value = start.portfolio
  for (let i = 0; i <= horizon; i++) {
    if (i === bought) value -= plan.downPayment
    if (i % 12 === 0 || i === horizon || i === bought) list.push({
      month: shiftMonth(start.month, i), without, with: value,
      equity: i < bought ? 0 : Math.max(0, plan.homeValue * (1 + plan.homeGrowth) ** ((i - bought) / 12) - balanceAfter(plan.loan * fx(bought), plan.loanRate, plan.loanMonths, i - bought) / fx(i)),
    })
    const added = start.contributionAt?.(shiftMonth(start.month, i + 1)) ?? plan.contribution
    without = without * (1 + growth) + added
    value = value * (1 + growth) + added + (i >= bought ? rent(i) - instalment(bought, i) : 0)
  }
  return list
}

/** Alımdan sonraki aylarda kira ve taksit; kredi bitene ya da hesap sona erene kadar. */
export function rentVersusLoan(plan: HousePlan, start: HouseStart, bought: number) {
  const { rent, instalment, rentTl, instalmentTl } = houseFlows(plan, start)
  let total = 0
  return Array.from({ length: Math.max(12, plan.loanMonths) }, (_, k) => {
    const i = bought + k, extra = instalment(bought, i) - rent(i)
    total += extra
    return { month: shiftMonth(start.month, i), rent: rent(i), instalment: instalment(bought, i), rentTl: rentTl(i), instalmentTl: instalmentTl(bought, i), extra, total }
  })
}

const around = (value: number, steps: number[]) => steps.map(s => Math.max(0, value + s))
/** Taksitin kiradan ilk üç yıldaki ortalama fazlası: satırlar aylık faiz, sütunlar doların yıllık artışı. */
export function rateFxGrid(plan: HousePlan, start: HouseStart, bought: number) {
  const rates = [...new Set(around(plan.loanRate, [-0.01, -0.005, 0, 0.005, 0.01, 0.015]))], growths = [-0.1, -0.05, 0, 0.05, 0.1].map(d => plan.fxGrowth + d)
  return { rates, growths, values: rates.map(loanRate => growths.map(fxGrowth => averagePressure({ ...plan, loanRate, fxGrowth }, start, bought, bought + 36))) }
}

export interface LoanOption {
  loan: number; downPayment: number; payment: number; planned: boolean; affordable: boolean; end: HouseEnd
  /** 0 rahat, 100 çok riskli: en düşük portföy, taksit yükü, düşüşten sonra kalan ve sondaki portföy. */
  risk: number
  /** Portföy sınırın altına hiç inmiyor ve taksit maaşa göre sınırı aşmıyor. */
  passes: boolean
  /** Sonda en çok varlık, koşulları geçen en yüksek kredi, dengeli seçim. */
  best: Array<'wealth' | 'largest' | 'balanced'>
}
/** Aynı ev farklı kredi tutarlarıyla: kredi azaldıkça peşinat aynı kadar artar. */
export function loanOptions(plan: HousePlan, start: HouseStart, bought: number): LoanOption[] {
  const total = plan.loan + plan.downPayment, most = Math.min(total, plan.homeValue * 0.8)
  const loans = [...new Set([...Array.from({ length: 7 }, (_, k) => Math.round(most * k / 6 / 1000) * 1000), plan.loan])].sort((a, b) => a - b)
  const part = (v: number) => Math.min(1, Math.max(0, v)), buffer = Math.max(1, plan.buffer)
  const rows = loans.map(loan => {
    const p = { ...plan, loan, downPayment: total - loan }, r = housePlan(p, start), m = r.months[Math.min(bought, r.months.length - 1)]!, end = r.outcome(m.index)
    const burden = m.burden === null ? 0 : m.burden, heavy = part((burden - plan.burdenLimit * 0.67) / Math.max(0.01, plan.burdenLimit * 0.33))
    const risk = 100 * (0.35 * part(1 - end.lowest / (buffer * 2)) + 0.3 * heavy + 0.2 * part(1 - m.afterShock / buffer) + 0.15 * part(1 - end.withHouse / (buffer * 4)))
    return { loan, downPayment: p.downPayment, payment: m.payment, planned: loan === plan.loan, affordable: m.afterDown >= 0, end, risk, burden, shocked: m.afterShock,
      passes: m.afterDown >= 0 && end.lowest >= plan.buffer && burden <= plan.burdenLimit, wealth: end.withHouse + end.equity }
  })
  const top = (list: typeof rows, score: (r: typeof rows[number]) => number) => list.reduce<typeof rows[number] | null>((a, b) => !a || score(b) > score(a) + 1e-9 ? b : a, null)
  const highest = [Math.max(1, ...rows.map(r => r.wealth)), Math.max(1, ...rows.map(r => Math.max(0, r.end.lowest) + r.end.withHouse)), Math.max(1, ...rows.map(r => r.shocked))] as const, fit = rows.filter(r => r.passes)
  const wealth = top(rows.filter(r => r.affordable), r => r.wealth), largest = top(fit, r => r.loan)
  const balanced = top(fit, r => 0.4 * part(r.wealth / highest[0]) + 0.3 * part((Math.max(0, r.end.lowest) + r.end.withHouse) / highest[1]) + 0.2 * (1 - part(r.burden / plan.burdenLimit)) + 0.1 * part(r.shocked / highest[2]))
  return rows.map(({ loan, downPayment, payment, planned, affordable, end, risk, passes }, i) => ({ loan, downPayment, payment, planned, affordable, end, risk, passes,
    best: [...rows[i] === wealth ? ['wealth' as const] : [], ...rows[i] === largest ? ['largest' as const] : [], ...rows[i] === balanced ? ['balanced' as const] : []] }))
}
/** Taksitin kiradan ilk üç yıldaki ortalama fazlası: satırlar aylık faiz, sütunlar kredi tutarı. */
export function rateLoanGrid(plan: HousePlan, start: HouseStart, bought: number) {
  const rates = [...new Set(around(plan.loanRate, [-0.01, -0.005, 0, 0.005, 0.01, 0.015]))], loans = [0.5, 0.75, 1, 1.25, 1.5].map(k => plan.loan * k)
  return { rates, loans, values: rates.map(loanRate => loans.map(loan => averagePressure({ ...plan, loanRate, loan }, start, bought, bought + 36))) }
}
