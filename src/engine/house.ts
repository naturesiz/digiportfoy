import { balanceAfter, monthlyRate, monthsBetween, payment } from './finance'
import { shiftMonth } from './months'
import type { HousePlan } from './plans'

export interface HouseStart {
  month: string; portfolio: number; usdTry: number; salary: number | null; until: string | null
  /** Aya göre katkı; verilmezse plandaki sabit katkı kullanılır. */
  contributionAt?: (month: string) => number
  /** Yıllık getiri ve dolar enflasyonu; getiri verilmezse plandaki kullanılır. Plandaki sınırlar bugünün parasıdır, enflasyonla büyür. */
  annual?: number; inflation?: number
  /** Rahat alımın aranmaya başladığı ay; verilmezse sondan dört yıl öncesi. */
  late?: string
}
export type CheckId = 'down' | 'buffer' | 'shock' | 'pressure' | 'burden'
export interface HouseMonth {
  month: string; index: number
  /** `down` o ayın fiyatıyla peşinattır. */
  portfolio: number; down: number; afterDown: number; afterShock: number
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
  /** Koşulları sağlayan aylar içinde puanı en yüksek olan: kalan para, düşüşe dayanma, taksit yükü ve emekliliğe yakınlık. */
  best: HouseMonth | null
  /** Emekliliğe yakın, daha kalın yastıkla alınan ilk ay. */
  safe: HouseMonth | null
  end: HouseEnd | null
  outcome: (index: number) => HouseEnd
}

/** Kira bu aydan sonra yalnız dolar enflasyonuyla artar: kısa vadeli artış varsayımı onlarca yıla uzatılamaz. */
const RENT_MONTHS = 120
/** Ay sırasına göre kur, kira, taksit ve evin fiyatı; tutarlar o ayın dolarıdır. */
export function houseFlows(plan: HousePlan, start: Pick<HouseStart, 'usdTry' | 'inflation'>) {
  const fx = (i: number) => start.usdTry * (1 + plan.fxGrowth) ** (i / 12)
  const rent = (i: number): number => i > RENT_MONTHS ? rent(RENT_MONTHS) * (1 + (start.inflation ?? 0)) ** ((i - RENT_MONTHS) / 12) : plan.rentTl * (1 + plan.rentGrowth) ** Math.floor(i / 12) / fx(i)
  /** Ev beklerken de değerlenir: geç alan, peşinatı ve krediyi o günün fiyatıyla bulur. */
  const price = (i: number) => (1 + plan.homeGrowth) ** (i / 12)
  const down = (i: number) => plan.downPayment * price(i), loanTl = (bought: number) => plan.loan * price(bought) * fx(bought)
  const instalmentTl = (bought: number, i: number) => i < bought || i >= bought + plan.loanMonths ? 0 : payment(loanTl(bought), plan.loanRate, plan.loanMonths)
  const instalment = (bought: number, i: number) => instalmentTl(bought, i) / fx(i)
  return {
    fx, rent, down, instalmentTl, instalment, rentTl: (i: number) => rent(i) * fx(i), home: (i: number) => plan.homeValue * price(i),
    debt: (bought: number, i: number) => i < bought ? 0 : balanceAfter(loanTl(bought), plan.loanRate, plan.loanMonths, i - bought) / fx(i),
    /** Ev yüzünden o ay portföye giren ya da çıkan: alım ayında peşinat, sonra ödenmeyen kira eksi taksit. */
    extra: (bought: number, i: number) => i < bought ? 0 : i === bought ? -down(i) : rent(i - 1) - instalment(bought, i - 1),
  }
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
  const horizon = horizonOf(start), growth = monthlyRate(start.annual ?? plan.portfolioReturn)
  const { instalment, down, home, debt: debtAt, extra } = houseFlows(plan, start), limit = (v: number, i: number) => v * (1 + (start.inflation ?? 0)) ** (i / 12)
  const contribution = (i: number) => start.contributionAt?.(shiftMonth(start.month, i)) ?? plan.contribution
  const portfolio = [start.portfolio]
  for (let i = 1; i <= horizon; i++) portfolio.push(portfolio[i - 1]! * (1 + growth) + contribution(i))

  const at = (i: number): HouseMonth => {
    const value = portfolio[i]!, afterDown = value - down(i), afterShock = value * (1 - plan.shock) - down(i)
    const pressure = averagePressure(plan, start, i, Math.min(i + 36, horizon + 1)), first = instalment(i, i)
    const burden = start.salary && start.salary > 0 ? first / limit(start.salary, i) : null
    const checks: HouseMonth['checks'] = [
      { id: 'down', ok: afterDown >= 0 }, { id: 'buffer', ok: afterDown >= limit(plan.buffer, i) },
      { id: 'shock', ok: afterShock >= limit(plan.buffer, i) }, { id: 'pressure', ok: pressure <= limit(plan.pressureLimit, i) },
      { id: 'burden', ok: burden === null ? null : burden <= plan.burdenLimit },
    ]
    return {
      month: shiftMonth(start.month, i), index: i, portfolio: value, down: down(i), afterDown, afterShock, payment: first, paymentLater: instalment(i, i + 35),
      pressure, burden, checks, fits: checks.every(c => c.id === 'burden' || c.ok),
    }
  }
  const all = portfolio.map((_, i) => at(i))
  const first = all.find(m => m.fits) ?? null
  const passed = (m: HouseMonth) => m.checks.filter(c => c.id !== 'burden' && c.ok).length
  const nearest = first ?? all.reduce((best, m) => passed(m) > passed(best) ? m : best)

  const near = Math.max(0, start.late ? Math.min(horizon, monthsBetween(start.month, start.late)) : horizon - 48)
  const cushion = (v: number, i: number) => Math.min(1, Math.max(0, v) / Math.max(1, limit(plan.buffer, i)))
  const score = (m: HouseMonth) => 0.3 * cushion(m.afterDown, m.index) + 0.25 * cushion(m.afterShock, m.index) + 0.2 * Math.min(1, m.afterDown / Math.max(1, m.portfolio))
    + 0.15 * (1 - Math.min(1, Math.max(0, m.pressure) / Math.max(1, limit(plan.pressureLimit, m.index)))) + 0.1 * (near ? Math.min(1, m.index / near) : 1)
  const best = all.filter(m => m.fits).reduce<{ m: HouseMonth; s: number } | null>((top, m) => { const s = score(m); return !top || s > top.s + 1e-9 ? { m, s } : top }, null)?.m ?? null
  const safe = all.find(m => best && m.index >= Math.max(near, best.index) && m.afterDown >= limit(plan.buffer * 1.5, m.index) && m.afterShock >= limit(plan.buffer, m.index) && m.pressure <= limit(plan.pressureLimit * 1.3, m.index)) ?? null

  const outcome = (n: number): HouseEnd => {
    let value = portfolio[n]! - down(n), lowest = value, low = n
    for (let m = n + 1; m <= horizon; m++) {
      value = value * (1 + growth) + contribution(m) + extra(n, m)
      if (value < lowest) { lowest = value; low = m }
    }
    const homeValue = home(horizon), debt = debtAt(n, horizon)
    return { month: shiftMonth(start.month, horizon), without: portfolio.at(-1)!, withHouse: value, equity: Math.max(0, homeValue - debt), homeValue, debt, lowest, lowestMonth: shiftMonth(start.month, low) }
  }
  return { months: all, today: all[0]!, first, nearest, best, safe, outcome, end: first && start.until && start.until > start.month ? outcome(first.index) : null }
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
  const part = (v: number) => Math.min(1, Math.max(0, v)), buffer = Math.max(1, plan.buffer * (1 + (start.inflation ?? 0)) ** (bought / 12))
  const rows = loans.map(loan => {
    const p = { ...plan, loan, downPayment: total - loan }, r = housePlan(p, start), m = r.months[Math.min(bought, r.months.length - 1)]!, end = r.outcome(m.index)
    const burden = m.burden === null ? 0 : m.burden, heavy = part((burden - plan.burdenLimit * 0.67) / Math.max(0.01, plan.burdenLimit * 0.33))
    const risk = 100 * (0.35 * part(1 - end.lowest / (buffer * 2)) + 0.3 * heavy + 0.2 * part(1 - m.afterShock / buffer) + 0.15 * part(1 - end.withHouse / (buffer * 4)))
    return { loan, downPayment: p.downPayment, payment: m.payment, planned: loan === plan.loan, affordable: m.afterDown >= 0, end, risk, burden, shocked: m.afterShock,
      passes: m.afterDown >= 0 && end.lowest >= buffer && burden <= plan.burdenLimit, wealth: end.withHouse + end.equity }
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
