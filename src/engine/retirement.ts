import { monthlyRate, monthsBetween } from './finance'
import type { CpiLookup } from './cpi'
import { shiftMonth, type MonthResult } from './months'
import { contributionAt, paceOf, pacesOf, type Pace } from './phases'
import type { Plan, RetirementPlan } from './plans'

/** Bütün tutarlar bugünün doları, bütün getiriler enflasyon düşülmüş orandır. */

export function futureValue(start: number, monthly: number, annual: number, months: number) {
  const r = monthlyRate(annual)
  if (Math.abs(r) < 1e-12) return start + monthly * months
  const growth = (1 + r) ** months
  return start * growth + monthly * (growth - 1) / r
}
function neededContribution(start: number, target: number, annual: number, months: number) {
  if (months <= 0) return null
  const r = monthlyRate(annual)
  if (Math.abs(r) < 1e-12) return (target - start) / months
  const growth = (1 + r) ** months
  return (target - start * growth) / ((growth - 1) / r)
}

/** Her ay eklenen tutar aydan aya değişebilir; `at` ayın tutarını verir. */
function grow(start: number, from: string, months: number, annual: number, at: (month: string) => number) {
  const r = monthlyRate(annual)
  let value = start
  for (let i = 1; i <= months; i++) value = value * (1 + r) + at(shiftMonth(from, i))
  return value
}

/** Emeklilikte ayın çekimi: emekli maaşı bağlandıktan sonra harcamadan düşülür. */
function drawnAt(plan: RetirementPlan) {
  const pensionFrom = shiftMonth(plan.birth, plan.pensionAge * 12)
  return (month: string) => Math.max(0, plan.monthlySpend - (month >= pensionFrom ? plan.pension : 0))
}
const planMonths = (plan: RetirementPlan, from: string) => Math.max(0, plan.endAge * 12 - monthsBetween(plan.birth, from))

/** Emeklilik başında elde olması gereken tutar: ay ay yolu sonuna kadar tam götüren para. */
function requiredAt(start: string, plan: RetirementPlan, annual: number, extraAt?: Extra) {
  const months = planMonths(plan, start), drawn = drawnAt(plan), shrink = 1 / (1 + monthlyRate(annual))
  let value = plan.reserve
  for (let i = months; i >= 1; i--) { const month = shiftMonth(start, i); value = (value + drawn(month) - (extraAt?.(month, true) ?? 0)) * shrink }
  return value
}

/** Katkı ve harcama dışında o ay portföye giren ya da çıkan para: evin peşinatı, taksiti ve ödenmeyen kira. */
export type Extra = (month: string, retired: boolean) => number

export interface RetirementCase {
  /** Emeklilikteki yıllık getiri. */
  annual: number
  /** Emeklilik ayında gereken ve beklenen tutar. */
  required: number; projected: number; ratio: number | null
  /** Hedefe yetmek için gereken aylık katkı; 0 ise bugünkü birikim tek başına yetiyor. */
  contribution: number | null
  /** Bugünden sonra hiç katkı yapılmasa bugünkü portföyün gerekene oranı. */
  coast: number | null
  /** Bugün emekli olunsa gereken tutar. */
  requiredNow: number
}
export interface Retirement {
  month: string; portfolio: number; age: number; retireAge: number; months: number
  /** Bugünkü aylık katkı; evre planı varsa sonraki aylarda değişir. */
  contribution: number
  contributionAt: (month: string) => number
  extraAt?: Extra
  paces: [Pace, Pace, Pace]
  /** Son 12 ayın bugünkü dolarla gideri ve portföyün o gideri kaç yıl karşıladığı. */
  expenses: number | null; runway: number | null
  /** Hedef harcamayı getirisiz kaç yıl karşılar. */
  targetRunway: number
  cases: [RetirementCase, RetirementCase, RetirementCase]
}

type Start = Pick<Retirement, 'month' | 'portfolio' | 'contributionAt' | 'extraAt'>
export function retirementCase(plan: RetirementPlan, start: Start, pace: number | Pace): RetirementCase {
  const { month, portfolio, extraAt } = start, { work, rest, saving } = paceOf(pace), months = Math.max(0, monthsBetween(month, plan.retireAt))
  const required = requiredAt(plan.retireAt > month ? plan.retireAt : month, plan, rest, extraAt)
  const extra = extraAt ? grow(0, month, months, work, m => extraAt(m, false)) : 0
  const projected = grow(portfolio, month, months, work, m => start.contributionAt(m) * saving) + extra
  const needed = neededContribution(portfolio, required - extra, work, months)
  return {
    annual: rest, required, projected, ratio: required > 0 ? projected / required : null,
    contribution: needed === null ? null : Math.max(0, needed), coast: required > 0 ? (portfolio * (1 + work) ** (months / 12) + extra) / required : null,
    requiredNow: requiredAt(month, plan, rest, extraAt),
  }
}

export function retirement(results: MonthResult[], plan: RetirementPlan, cpi: CpiLookup, plans: Plan[] = []): Retirement | null {
  const last = results.at(-1)
  if (!last) return null
  // Son bir iki ayın endeksi daha yayınlanmamış olabilir; o aylar son bilinen endeksle sayılır.
  let base = last.month
  for (let i = 0; i < 6 && !cpi(base); i++) base = shiftMonth(base, -1)
  const now = cpi(base)?.value
  const real = (month: string, value: number) => now ? value * now / (month > base ? now : cpi(month)?.value ?? now) : value
  const window = results.slice(-24)
  const at = contributionAt(plans, plan.contribution
    ?? Math.max(0, window.reduce((s, r) => s + real(r.month, r.contribution - r.withdrawal), 0) / window.length))
  const contribution = at(shiftMonth(last.month, 1))
  const year = results.slice(-12)
  const expenses = year.length === 12 && year.every(r => r.record.expenses !== null) ? year.reduce((s, r) => s + real(r.month, r.record.expenses!), 0) : null
  const months = Math.max(0, monthsBetween(last.month, plan.retireAt)), portfolio = last.close
  const paces = pacesOf(plan, plans), cases = paces.map(p => retirementCase(plan, { month: last.month, portfolio, contributionAt: at }, p)) as Retirement['cases']
  return {
    month: last.month, portfolio, age: monthsBetween(plan.birth, last.month) / 12, retireAge: monthsBetween(plan.birth, plan.retireAt) / 12, months,
    contribution, contributionAt: at, paces, expenses, runway: expenses ? portfolio / expenses : null, targetRunway: portfolio / (plan.monthlySpend * 12), cases,
  }
}

export interface WealthMonth { month: string; open: number; gain: number; /** Eklenen artı, çekilen eksi. */ flow: number; value: number; retired: boolean }
/** Ay ay portföy: emekliliğe kadar katkıyla büyür, sonra harcama düşer. Para bitince durur. */
export function wealthMonths(r: Retirement, plan: RetirementPlan, pace: number | Pace): WealthMonth[] {
  const { work, rest, saving } = paceOf(pace), before = monthlyRate(work), after = monthlyRate(rest), drawn = drawnAt(plan)
  const total = planMonths(plan, r.month), list: WealthMonth[] = []
  let open = Math.max(0, r.portfolio)
  for (let i = 1; i <= total; i++) {
    const month = shiftMonth(r.month, i), retired = i > r.months, gain = open * (retired ? after : before)
    const wanted = (retired ? -drawn(month) : r.contributionAt(month) * saving) + (r.extraAt?.(month, retired) ?? 0)
    const value = Math.max(0, open + gain + wanted)
    list.push({ month, open, gain, flow: value - open - gain, value, retired })
    if (value <= 0) break
    open = value
  }
  return list
}

/** Yıl yıl portföy: ay ay hesabın bugünü, her on ikinci ayı ve sonu. */
export function wealthPath(r: Retirement, plan: RetirementPlan, pace: number | Pace) {
  const months = wealthMonths(r, plan, pace)
  return [{ month: r.month, value: r.portfolio, retired: r.months === 0 }, ...months.filter((_, i) => (i + 1) % 12 === 0 || i === months.length - 1).map(({ month, value, retired }) => ({ month, value, retired }))]
}

export interface Growth { month: string; start: number; added: number; gained: number }
/** Portföy `limit` tutarına ulaştığında bugünkü paranın, eklenenin ve getirinin payı; emekliliğe kadar ulaşmıyorsa null. */
export function growthTo(months: WealthMonth[], limit: number): Growth | null {
  const at = months.findIndex(m => m.value >= limit), first = months[0]
  if (at < 0 || !first || first.open >= limit || months[at]!.retired) return null
  const seen = months.slice(0, at + 1)
  return { month: seen.at(-1)!.month, start: first.open, added: seen.reduce((s, m) => s + m.flow, 0), gained: seen.reduce((s, m) => s + m.gain, 0) }
}

export interface Segment { name: string; from: string; to: string; months: number; open: number; flow: number; gain: number; close: number }
/** Planın bölümleri: katkı evreleri, emeklilik ve emekli maaşı. Her sınırda yeni bölüm başlar. */
export function segments(months: WealthMonth[], plan: RetirementPlan, phases: Array<{ from: string; name: string }> = []): Segment[] {
  const first = months[0]
  if (!first) return []
  const pensionFrom = shiftMonth(plan.birth, plan.pensionAge * 12), retire = months.find(m => m.retired)?.month
  const marks = [
    { from: first.month, name: phases.findLast(p => p.from <= first.month)?.name || (first.retired ? 'Emeklilik' : 'Birikim') },
    ...phases.filter(p => p.from > first.month && (!retire || p.from < retire)).map(p => ({ from: p.from, name: p.name || 'Yeni evre' })),
    ...retire && retire > first.month ? [{ from: retire, name: 'Emeklilik' }] : [],
    ...plan.pension > 0 && retire && pensionFrom > retire ? [{ from: pensionFrom, name: 'Emekli maaşıyla' }] : [],
  ]
  return marks.flatMap((mark, i) => {
    const seen = months.filter(m => m.month >= mark.from && (!marks[i + 1] || m.month < marks[i + 1]!.from))
    return seen.length ? [{ name: mark.name, from: seen[0]!.month, to: seen.at(-1)!.month, months: seen.length, open: seen[0]!.open, close: seen.at(-1)!.value,
      flow: seen.reduce((s, m) => s + m.flow, 0), gain: seen.reduce((s, m) => s + m.gain, 0) }] : []
  })
}

/** Emeklilikte `start` tutarı, verilen aylık harcamayla kaç yıl dayanır? Planın sonuna yetiyorsa null. */
export function lastingYears(plan: RetirementPlan, start: number, spend: number, annual: number, from = plan.retireAt, extraAt?: Extra) {
  const rate = monthlyRate(annual), total = planMonths(plan, from), drawn = drawnAt({ ...plan, monthlySpend: spend })
  let value = start
  for (let i = 1; i <= total; i++) {
    const month = shiftMonth(from, i)
    value = value * (1 + rate) - drawn(month) + (extraAt?.(month, true) ?? 0)
    if (value < 0) return (i - 1) / 12
  }
  return null
}

const shifted = (p: Pace, by: number): Pace => ({ ...p, work: p.work + by, rest: p.rest + by })
/** Harcama ve getiri birlikte değişince karşılama oranı: satırlar harcama, sütunlar getirinin orta duruma farkı. */
export function spendReturnGrid(plan: RetirementPlan, r: Retirement) {
  const spends = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5].map(k => plan.monthlySpend * k)
  const changes = [-0.02, -0.015, -0.01, -0.005, 0, 0.005, 0.01, 0.015, 0.02]
  return { spends, changes, ratio: spends.map(monthlySpend => changes.map(d => retirementCase({ ...plan, monthlySpend }, r, shifted(r.paces[1], d)).ratio)) }
}

/** Emekli olunan yaşa göre birikecek, gerekecek ve o parayla sonuna kadar yapılabilecek aylık harcama. */
export function retireAges(plan: RetirementPlan, r: Retirement) {
  const planned = Math.round(r.retireAge), first = Math.max(Math.ceil(r.age), Math.min(planned - 4, 55))
  const ages = [...new Set([first, planned - 2, planned, planned + 2, planned + 5, 55, 60, 65])].filter(a => a >= r.age && a < plan.endAge).sort((a, b) => a - b)
  return ages.map(age => {
    const p = { ...plan, retireAt: shiftMonth(plan.birth, age * 12) }, c = retirementCase(p, r, r.paces[1])
    return { age, month: p.retireAt, planned: age === planned, ...c, spend: affordable(p, c.projected, c.annual, r.extraAt) }
  })
}
/** `start` tutarının planın sonuna kadar kaldırdığı en yüksek aylık harcama. */
export function affordable(plan: RetirementPlan, start: number, annual: number, extraAt?: Extra) {
  let low = 0, high = Math.max(0, start) / 6 + plan.pension
  for (let i = 0; i < 50; i++) {
    const mid = (low + high) / 2
    if (requiredAt(plan.retireAt, { ...plan, monthlySpend: mid }, annual, extraAt) <= start) low = mid; else high = mid
  }
  return low
}

export interface Change { label: string; ratio: number | null }
/** Tek bir varsayım değişirse karşılama oranı ne olur? */
export function sensitivities(plan: RetirementPlan, r: Retirement): Change[] {
  const mid = r.paces[1], ratio = (p: Partial<RetirementPlan>, pace = mid) => retirementCase({ ...plan, ...p }, r, pace).ratio
  const list: Change[] = [
    { label: 'Getiri 1 puan düşük', ratio: ratio({}, shifted(mid, -0.01)) }, { label: 'Getiri 1 puan yüksek', ratio: ratio({}, shifted(mid, 0.01)) },
    { label: 'Harcama %10 fazla', ratio: ratio({ monthlySpend: plan.monthlySpend * 1.1 }) }, { label: 'Harcama %10 az', ratio: ratio({ monthlySpend: plan.monthlySpend * 0.9 }) },
    { label: 'Katkı dörtte bir az', ratio: ratio({}, { ...mid, saving: 0.75 }) }, { label: 'Katkı dörtte bir fazla', ratio: ratio({}, { ...mid, saving: 1.25 }) },
    { label: '2 yıl geç emeklilik', ratio: ratio({ retireAt: shiftMonth(plan.retireAt, 24) }) },
  ]
  if (r.months > 24) list.push({ label: '2 yıl erken emeklilik', ratio: ratio({ retireAt: shiftMonth(plan.retireAt, -24) }) })
  if (plan.pension) list.push({ label: 'Emekli maaşı hiç gelmezse', ratio: ratio({ pension: 0 }) })
  return list
}

/**
 * Getiri sırası: üç yolun da yıllık ortalaması aynıdır, yalnız kötü yılların yeri değişir.
 * İlk ya da son üç yıl toplam %30 kaybeder; kalan yıllar ortalamayı tutturacak kadar yüksektir.
 */
export function returnOrder(plan: RetirementPlan, r: Retirement) {
  const total = Math.floor(Math.max(0, plan.endAge * 12 - monthsBetween(plan.birth, plan.retireAt)) / 12), bad = 3
  if (total < 8) return null
  const mid = plan.returns[1], loss = 0.7 ** (1 / bad), rest = ((1 + mid) ** total / 0.7) ** (1 / (total - bad))
  const start = Math.max(0, r.cases[1].projected), drawn = drawnAt(plan)
  const path = (factor: (year: number) => number) => {
    const list = [start]
    for (let y = 0; y < total; y++) {
      const g = factor(y) ** (1 / 12)
      let value = list[y]!
      for (let i = 1; i <= 12 && value > 0; i++) { const month = shiftMonth(plan.retireAt, y * 12 + i); value = Math.max(0, value * g - drawn(month) + (r.extraAt?.(month, true) ?? 0)) }
      list.push(value)
    }
    return list
  }
  return { even: path(() => 1 + mid), early: path(y => y < bad ? loss : rest), late: path(y => y >= total - bad ? loss : rest) }
}

/** Portföyün `limit` tutarını emekliliğe kadar ilk geçtiği ay; geçmeyecekse null. */
export const reaches = (months: WealthMonth[], limit: number) => months.find(m => !m.retired && m.value >= limit)?.month ?? null

export interface Readiness {
  month: string
  /** O gün emekli olunsa, hiç eklenmese ve katkı sürse gerekenin ne kadarı. */
  now: number | null; coast: number | null; funding: number | null
  /** Hedefi tam tutturan aylık katkı. */
  needed: number | null
}
/** Katkısız ev alınamaz; o yüzden ilk iki ölçü `alone` planıyla, ev almadan sayılır. */
const ready = (plan: RetirementPlan, start: Start, pace: Pace, alone = plan, portfolio = start.portfolio): Readiness => {
  const c = retirementCase(plan, start, pace), free = start.extraAt ? retirementCase(alone, { ...start, portfolio, extraAt: undefined }, pace) : c
  return { month: start.month, now: free.requiredNow > 0 ? portfolio / free.requiredNow : null, coast: free.coast, funding: c.ratio, needed: c.contribution }
}

export interface ReadinessChange { from: string; to: string; total: number; /** Portföyün büyümesinin, kalan sürenin kısalmasının ve katkının değişmesinin payı; toplamları `total`dir. */ portfolio: number; time: number; contribution: number }
/** Geçmiş her ay, bugünkü plana göre hedefin ne kadarı hazırdı; son ayın değişimi parçalarına ayrılır. */
export function readiness(results: MonthResult[], plan: RetirementPlan, cpi: CpiLookup, plans: Plan[] = [], extraAt?: Extra, alone = plan): { months: Readiness[]; change: ReadinessChange | null } {
  const last = results.at(-1)
  if (!last) return { months: [], change: null }
  let base = last.month
  for (let i = 0; i < 6 && !cpi(base); i++) base = shiftMonth(base, -1)
  const now = cpi(base)?.value, real = (month: string, v: number) => now && month <= base ? v * now / (cpi(month)?.value ?? now) : v
  const list = results.map((r, i) => {
    const seen = results.slice(Math.max(0, i - 23), i + 1), saving = plan.contribution ?? Math.max(0, seen.reduce((s, x) => s + real(x.month, x.contribution - x.withdrawal), 0) / seen.length)
    return { month: r.month, value: real(r.month, r.close), saving }
  })
  const pace = pacesOf(plan, plans)[1]
  // Ev bugün alınıyorsa peşinat bugünkü portföyden çıkar; önceki aylardan bakınca zaten yoldadır.
  const at = (month: string, value: number, saving: number) => ready(plan, { month, portfolio: value + (month === last.month ? extraAt?.(month, false) ?? 0 : 0), contributionAt: contributionAt(plans, saving), extraAt }, pace, alone, value)
  const months = list.map(x => at(x.month, x.value, x.saving)), a = list.at(-2), b = list.at(-1)!
  const steps = a && [at(a.month, a.value, a.saving), at(a.month, b.value, a.saving), at(b.month, b.value, a.saving), at(b.month, b.value, b.saving)].map(x => x.funding)
  const known = steps && steps.every((v): v is number => v !== null) ? steps : null
  return { months, change: a && known ? { from: a.month, to: b.month, total: known[3]! - known[0]!, portfolio: known[1]! - known[0]!, time: known[2]! - known[1]!, contribution: known[3]! - known[2]! } : null }
}

/** Bugünden emekliliğe yıl yıl: portföy orta getiriyle büyürken aynı oranlar. */
export function readinessAhead(plan: RetirementPlan, r: Retirement, alone: { plan: RetirementPlan; r: Retirement } = { plan, r }): Readiness[] {
  const path = r.extraAt ? wealthMonths(alone.r, alone.plan, r.paces[1]) : null
  return [{ month: r.month, value: r.portfolio, retired: false }, ...wealthMonths(r, plan, r.paces[1]).filter((m, i) => !m.retired && ((i + 1) % 12 === 0 || i + 1 === r.months))]
    .map((m, i) => ready(plan, { ...r, month: m.month, portfolio: m.value }, r.paces[1], alone.plan, !path ? m.value : i ? path.find(x => x.month === m.month)?.value ?? 0 : alone.r.portfolio))
}
