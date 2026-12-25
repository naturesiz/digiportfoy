import type { MonthResult } from './months'
import type { RiskPlan } from './plans'
import { PROPERTY, type Account } from './types'

const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0)

/** Başlangıç varsayımları: sınıf başına yaklaşık yıllık getiri, oynaklık ve ortak piyasa etkisi. */
const START: Array<[string, number, number, number]> = [
  ['ETF', 0.07, 0.15, 0.9], ['ABD hissesi', 0.08, 0.18, 0.9], ['BIST', 0.08, 0.35, 0.5], ['Fon', 0.06, 0.12, 0.7],
  ['Para piyasası', 0.04, 0.06, 0.1], ['Tahvil', 0.04, 0.12, 0.1], ['Emtia', 0.04, 0.17, 0.3], ['Kripto', 0.1, 0.65, 0.5],
  ['Nakit', 0.02, 0.01, 0], ['Karma', 0.06, 0.12, 0.8], ['Diğer', 0.05, 0.15, 0.5],
]
export const startRiskPlan = (): RiskPlan => ({
  id: 'risk', riskFree: 0.04, updatedAt: 0,
  classes: START.map(([name, expected, risk]) => ({ name, expected, risk })),
  correlation: START.map((a, i) => START.map((b, j) => i === j ? 1 : Math.round(a[3] * b[3] * 100) / 100)),
})

/** Tutarlı (simetrik ve pozitif yarı tanımlı) korelasyon tablosu mu? Değilse toplam risk anlamsız çıkar. */
export function validCorrelation(matrix: number[][], tolerance = 1e-10) {
  const lower = matrix.map(() => matrix.map(() => 0))
  for (let i = 0; i < matrix.length; i++) {
    if (matrix[i]!.length !== matrix.length || Math.abs(matrix[i]![i]! - 1) > tolerance) return false
    for (let j = 0; j <= i; j++) {
      const value = matrix[i]![j]!
      if (!(Math.abs(value) <= 1) || Math.abs(value - matrix[j]![i]!) > tolerance) return false
      let rest = value
      for (let k = 0; k < j; k++) rest -= lower[i]![k]! * lower[j]![k]!
      if (i === j) {
        if (rest < -tolerance) return false
        lower[i]![i] = Math.sqrt(Math.max(0, rest))
      } else if (lower[j]![j]! > tolerance) lower[i]![j] = rest / lower[j]![j]!
      else if (Math.abs(rest) > tolerance) return false
    }
  }
  return true
}

/** Son kapanıştaki sınıf tutarları; mülk girmez. */
export function classWeights(result: MonthResult, accounts: Account[]) {
  const classes = new Map(accounts.map(a => [a.id, a.assetClass])), totals = new Map<string, number>()
  for (const row of result.rows) {
    const name = classes.get(row.accountId) ?? 'Diğer'
    if (name !== PROPERTY && row.close > 0) totals.set(name, (totals.get(name) ?? 0) + row.close)
  }
  return totals
}

/** Her sınıfın TL'ye bağlı payı; payı yazılmamış hesap dolar sayılır. */
export function liraWeights(result: MonthResult, accounts: Account[], weights: ReadonlyMap<string, number>) {
  const byId = new Map(accounts.map(a => [a.id, a])), shares = new Map<string, number>()
  for (const row of result.rows) {
    const a = byId.get(row.accountId), total = a && weights.get(a.assetClass)
    if (a && total && row.close > 0) shares.set(a.assetClass, (shares.get(a.assetClass) ?? 0) + row.close * (a.tlShare ?? 0) / total)
  }
  return shares
}

export interface RiskModel {
  expected: number; risk: number; sharpe: number | null
  monthlyRisk: number; monthlySharpe: number | null
  /** Yıllık; %95 güvenle en çok kayıp ve kalan %5'in ortalaması. */
  var95: number; cvar95: number
  /** 1 ise dağıtmanın faydası yok; büyüdükçe riskler birbirini götürüyor. */
  diversification: number | null
  /** Farklı sınıflar arasındaki ağırlıklı ortalama korelasyon; tek sınıfta null. */
  correlation: number | null
  /** Dolar kurundan gelen riskin toplam riskteki payı. */
  currencyShare: number
  parts: Array<{ name: string; weight: number; contribution: number; efficiency: number | null }>
}

/** Dolar kurunun yıllık oynaklığı ve sınıfların TL'ye bağlı payı. */
export interface CurrencyRisk { risk: number; share: ReadonlyMap<string, number> }
/** Kur yükselirken TL varlıkların kendi fiyatının da yükselme eğilimi; Numbers'taki Risk sayfasının varsayımı. */
const CURRENCY_CORRELATION = -0.3

/** Sınıf ağırlıklarından yıllık beklenen getiri ve risk. Varsayımı olmayan sınıf varsa adlarını döner. */
export function riskModel(plan: RiskPlan, weights: ReadonlyMap<string, number>, currency?: CurrencyRisk): RiskModel | { missing: string[] } | null {
  const total = [...weights.values()].reduce((s, v) => s + v, 0)
  if (!(total > 0) || !validCorrelation(plan.correlation)) return null
  const missing = [...weights.keys()].filter(n => !plan.classes.some(c => c.name === n))
  if (missing.length) return { missing }
  const w = plan.classes.map(c => (weights.get(c.name) ?? 0) / total)
  const sigma = plan.classes.map(c => c.risk)
  // Kur ortak bir etkendir: TL'ye bağlı sınıfların hepsini aynı anda etkiler.
  const fx = plan.classes.map(c => (currency?.share.get(c.name) ?? 0) * (currency?.risk ?? 0))
  const own = sigma.map((si, i) => dot(sigma.map((sj, j) => si * sj * plan.correlation[i]![j]!), w))
  const covW = own.map((v, i) => v + dot(sigma.map((sj, j) => fx[i]! * fx[j]! + CURRENCY_CORRELATION * ((fx[i]! && sigma[i]! * fx[j]!) + (fx[j]! && sj * fx[i]!))), w))
  const variance = Math.max(0, dot(w, covW)), risk = Math.sqrt(variance)
  const expected = dot(w, plan.classes.map(c => c.expected))
  const sharpe = risk > 0 ? (expected - plan.riskFree) / risk : null
  const alone = plan.classes.map((c, i) => Math.sqrt(Math.max(0, c.risk ** 2 + fx[i]! ** 2 + 2 * CURRENCY_CORRELATION * c.risk * fx[i]!)))
  const same = dot(w, w)
  return {
    expected, risk, sharpe, monthlyRisk: risk / Math.sqrt(12), monthlySharpe: sharpe === null ? null : sharpe / Math.sqrt(12),
    var95: Math.max(0, 1.645 * risk - expected), cvar95: Math.max(0, 2.063 * risk - expected),
    diversification: risk > 0 ? dot(w, alone) / risk : null,
    correlation: same < 1 - 1e-9 ? (dot(w, plan.correlation.map(row => dot(row, w))) - same) / (1 - same) : null,
    currencyShare: variance > 0 ? 1 - dot(w, own) / variance : 0,
    parts: plan.classes.map((c, i) => ({
      name: c.name, weight: w[i]!, contribution: variance > 0 ? w[i]! * covW[i]! / variance : 0,
      efficiency: alone[i]! > 0 ? (c.expected - plan.riskFree) / alone[i]! : null,
    })).filter(p => p.weight > 0).sort((a, b) => b.contribution - a.contribution),
  }
}

/** Bütün sınıf çiftleri aynı korelasyonda olsaydı toplam risk. */
export function riskAtCorrelation(plan: RiskPlan, weights: ReadonlyMap<string, number>, level: number, currency?: CurrencyRisk) {
  const model = riskModel({ ...plan, correlation: plan.classes.map((_, i) => plan.classes.map((_, j) => i === j ? 1 : level)) }, weights, currency)
  return model && 'risk' in model ? model.risk : null
}

/** Denenen yüzdelerle risk. Elde olmayan sınıfın TL payı bilinmez: BIST TL'ye, diğerleri dolara bağlı sayılır. */
export function tryWeights(plan: RiskPlan, shares: ReadonlyMap<string, number>, currency: CurrencyRisk): RiskModel | null {
  const used = new Map([...shares].filter(([, v]) => v > 0))
  const share = new Map([...used.keys()].map(n => [n, currency.share.get(n) ?? (n === 'BIST' ? 1 : 0)]))
  const model = riskModel(plan, used, { risk: currency.risk, share })
  return model && 'risk' in model ? model : null
}

export interface MeasuredRisk {
  months: number
  /** Aylık getirilerin yıla çevrilmiş oynaklığı. */
  volatility: number | null
  sortino: number | null; calmar: number | null
  beta: { value: number; months: number } | null
  /** Piyasadan ayda ortalama ne kadar fazla kazanıldığı ve bunun kendi dalgalanmasına oranı (yıllık). */
  versus: { monthly: number; ratio: number | null } | null
}

/** Ay kapanışlarından ölçülen risk. `market` ayın piyasa getirisidir. */
export function measuredRisk(results: MonthResult[], riskFree: number, market: (month: string) => number | null): MeasuredRisk | null {
  if (!results.length || results.some(r => r.rate === null)) return null
  const rates = results.map(r => r.rate!), n = rates.length
  const mean = (list: number[]) => list.reduce((s, v) => s + v, 0) / list.length
  const average = mean(rates)
  const target = (1 + riskFree) ** (1 / 12) - 1
  const year = rates.slice(-12), downside = Math.sqrt(mean(year.map(r => Math.min(r - target, 0) ** 2)))
  const drop = -Math.min(...results.map(r => r.drawdown))
  const pairs = results.flatMap(r => { const m = market(r.month); return m === null ? [] : [[r.rate!, m] as const] })
  const mx = mean(pairs.map(p => p[1])), my = mean(pairs.map(p => p[0]))
  const spread = pairs.reduce((s, p) => s + (p[1] - mx) ** 2, 0)
  const gaps = pairs.map(p => p[0] - p[1]), gap = my - mx
  const gapSpread = Math.sqrt(gaps.reduce((s, g) => s + (g - gap) ** 2, 0) / (gaps.length - 1))
  return {
    months: n,
    volatility: n > 2 ? Math.sqrt(rates.reduce((s, r) => s + (r - average) ** 2, 0) / (n - 1)) * Math.sqrt(12) : null,
    sortino: n >= 12 && downside > 0 ? (mean(year) - target) / downside * Math.sqrt(12) : null,
    calmar: n >= 12 && drop > 0 ? ((results.at(-1)!.index / results[0]!.index * (1 + rates[0]!)) ** (12 / n) - 1) / drop : null,
    beta: pairs.length >= 12 && spread > 0 ? { value: pairs.reduce((s, p) => s + (p[1] - mx) * (p[0] - my), 0) / spread, months: pairs.length } : null,
    versus: pairs.length >= 12 ? { monthly: gap, ratio: gapSpread > 0 ? gap / gapSpread * Math.sqrt(12) : null } : null,
  }
}

export type GaugeState = 'good' | 'fair' | 'poor'
export interface Gauge { label: string; range: string; value: number; percent?: boolean; state: GaugeState }
const higher = (v: number, fair: number, good: number): GaugeState => v >= good ? 'good' : v >= fair ? 'fair' : 'poor'
const within = (v: number, low: number, high: number, slack: number): GaugeState => v >= low && v <= high ? 'good' : v >= low - slack && v <= high + slack ? 'fair' : 'poor'
/** Göstergelerin iyi aralıkları. Ölçülemeyen gösterge listeye girmez. */
export function gauges(model: RiskModel, measured: MeasuredRisk | null): Gauge[] {
  const list: Gauge[] = [
    { label: 'Beklenen yıllık getiri', range: 'İyi: %8 ve üstü. Zayıf: %4’ün altı', value: model.expected, percent: true, state: higher(model.expected, 0.04, 0.08) },
    { label: 'Yıllık risk', range: 'İyi: %10’a kadar. Zayıf: %18’in üstü', value: model.risk, percent: true, state: model.risk <= 0.1 ? 'good' : model.risk <= 0.18 ? 'fair' : 'poor' },
  ]
  if (model.sharpe !== null) list.push({ label: 'Riskin karşılığı (Sharpe)', range: 'İyi: 0,5 ve üstü. Zayıf: 0,3’ün altı', value: model.sharpe, state: higher(model.sharpe, 0.3, 0.5) })
  if (model.correlation !== null) list.push({ label: 'Ortalama korelasyon', range: 'İyi: 0,4’e kadar. Zayıf: 0,7’nin üstü', value: model.correlation, state: model.correlation <= 0.4 ? 'good' : model.correlation <= 0.7 ? 'fair' : 'poor' })
  if (model.diversification !== null) list.push({ label: 'Dağıtmanın katkısı', range: 'İyi: 1,3 ve üstü. Zayıf: 1,1’in altı', value: model.diversification, state: higher(model.diversification, 1.1, 1.3) })
  if (measured?.beta) list.push({ label: 'Nasdaq’a duyarlılık (beta)', range: 'İyi: 0,6 ile 1,2 arası; altı piyasadan bağımsız, üstü daha sert', value: measured.beta.value, state: within(measured.beta.value, 0.6, 1.2, 0.4) })
  if (measured?.versus?.ratio != null) list.push({ label: 'Nasdaq’a göre bilgi oranı', range: 'İyi: 0 ve üstü. Zayıf: −0,3’ün altı', value: measured.versus.ratio, state: higher(measured.versus.ratio, -0.3, 0) })
  return list
}
/** Sınıfın riskteki payı portföydeki payının kaç katı? 1’in üstü, yer kapladığından çok risk taşır. */
export const riskMultiple = (p: { weight: number; contribution: number }) => p.weight > 0 ? p.contribution / p.weight : null
/** Kurun `days` iş gününde beklenen oynaması; yılda 252 iş günü. */
export const currencyDays = (annual: number, days: number) => annual * Math.sqrt(days / 252)

export interface Tail { /** Yirmi ayın en kötüsünün sınırı. */ limit: number; /** Sınırın altındaki ayların ortalaması. */ average: number; worst: number; months: number }
/** Gerçekleşen aylık getirilerin en kötü %5’i; yirmi aydan kısa geçmişte anlamı yoktur. */
export function monthlyTail(results: MonthResult[]): Tail | null {
  const rates = results.flatMap(r => r.rate ?? []).sort((a, b) => a - b)
  if (rates.length < 20) return null
  const at = (rates.length - 1) * 0.05, low = Math.floor(at), limit = rates[low]! + (rates[low + 1]! - rates[low]!) * (at - low)
  const below = rates.filter(r => r <= limit)
  return { limit, average: below.reduce((s, v) => s + v, 0) / below.length, worst: rates[0]!, months: rates.length }
}

/** Aylık getiri ve katkıyla `target` tutarına kaç ay var? 100 yılda ulaşılmıyorsa null. */
export function monthsTo(start: number, target: number, monthly: number, contribution: number) {
  let value = start
  for (let i = 0; i <= 1200; i++) { if (value >= target - 1e-6) return i; value = value * (1 + monthly) + contribution }
  return null
}

/** Mülkü risk hesabına katar: yıllık %3 getiri ve %8 risk; borsalarla ilgisiz sayılır. */
export function withProperty(plan: RiskPlan): RiskPlan {
  if (plan.classes.some(c => c.name === PROPERTY)) return plan
  return { ...plan, classes: [...plan.classes, { name: PROPERTY, expected: 0.03, risk: 0.08 }], correlation: [...plan.correlation.map(r => [...r, 0]), [...plan.classes.map(() => 0), 1]] }
}

export interface TargetRow { name: string; now: number; target: number; /** Hedefe gelmek için alınacak (artı) ya da azaltılacak (eksi) pay. */ gap: number }
/** Sınıfların bugünkü ve hedef payı. Hedef yazılmamışsa null; hedefi olmayan sınıfın hedefi sıfırdır. */
export function targetRows(plan: RiskPlan, weights: ReadonlyMap<string, number>): TargetRow[] | null {
  const targets = new Map(plan.classes.flatMap(c => c.target ? [[c.name, c.target] as const] : []))
  const total = [...weights.values()].reduce((s, v) => s + v, 0)
  if (!targets.size || total <= 0) return null
  return [...new Set([...targets.keys(), ...weights.keys()])].map(name => { const now = (weights.get(name) ?? 0) / total, target = targets.get(name) ?? 0; return { name, now, target, gap: target - now } })
    .sort((a, b) => b.target - a.target || b.now - a.now)
}

/** Standart normal dağılımda x'in altında kalma olasılığı (Abramowitz ve Stegun 26.2.17). */
function normalBelow(x: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const tail = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return x > 0 ? 1 - tail : tail
}
export interface Outlook {
  expected: number; risk: number; sharpe: number | null
  /** Üç dönemin ikisinde sonuç bu aralıkta kalır. */
  low: number; high: number
  /** Yirmide bir bundan kötüsü ya da iyisi olur; `worst` o en kötülerin ortalaması. */
  bad: number; worst: number; good: number
  /** Dönemin ekside bitme olasılığı. */
  lossChance: number
}
/** Numbers'taki Risk özetinin iki sütunu: önümüzdeki ay ve önümüzdeki yıl için beklenen kazanç ve kayıp. */
export function outlook(model: Pick<RiskModel, 'expected' | 'risk' | 'monthlyRisk' | 'sharpe' | 'monthlySharpe'>): { month: Outlook; year: Outlook } {
  const at = (expected: number, risk: number, sharpe: number | null): Outlook => ({
    expected, risk, sharpe, low: expected - risk, high: expected + risk, bad: expected - 1.645 * risk, worst: expected - 2.063 * risk, good: expected + 1.645 * risk,
    lossChance: risk > 0 ? normalBelow(-expected / risk) : expected < 0 ? 1 : 0,
  })
  return { month: at((1 + model.expected) ** (1 / 12) - 1, model.monthlyRisk, model.monthlySharpe), year: at(model.expected, model.risk, model.sharpe) }
}
