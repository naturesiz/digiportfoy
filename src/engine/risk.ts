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

export interface RiskModel {
  expected: number; risk: number; sharpe: number | null
  monthlyRisk: number; monthlySharpe: number | null
  /** Yıllık; %95 güvenle en çok kayıp ve kalan %5'in ortalaması. */
  var95: number; cvar95: number
  /** 1 ise dağıtmanın faydası yok; büyüdükçe riskler birbirini götürüyor. */
  diversification: number | null
  parts: Array<{ name: string; weight: number; contribution: number }>
}

/** Sınıf ağırlıklarından yıllık beklenen getiri ve risk. Varsayımı olmayan sınıf varsa adlarını döner. */
export function riskModel(plan: RiskPlan, weights: ReadonlyMap<string, number>): RiskModel | { missing: string[] } | null {
  const total = [...weights.values()].reduce((s, v) => s + v, 0)
  if (!(total > 0) || !validCorrelation(plan.correlation)) return null
  const missing = [...weights.keys()].filter(n => !plan.classes.some(c => c.name === n))
  if (missing.length) return { missing }
  const w = plan.classes.map(c => (weights.get(c.name) ?? 0) / total)
  const sigma = plan.classes.map(c => c.risk)
  const covW = sigma.map((si, i) => dot(sigma.map((sj, j) => si * sj * plan.correlation[i]![j]!), w))
  const variance = Math.max(0, dot(w, covW)), risk = Math.sqrt(variance)
  const expected = dot(w, plan.classes.map(c => c.expected))
  const sharpe = risk > 0 ? (expected - plan.riskFree) / risk : null
  return {
    expected, risk, sharpe, monthlyRisk: risk / Math.sqrt(12), monthlySharpe: sharpe === null ? null : sharpe / Math.sqrt(12),
    var95: Math.max(0, 1.645 * risk - expected), cvar95: Math.max(0, 2.063 * risk - expected),
    diversification: risk > 0 ? dot(w, sigma) / risk : null,
    parts: plan.classes.map((c, i) => ({ name: c.name, weight: w[i]!, contribution: variance > 0 ? w[i]! * covW[i]! / variance : 0 }))
      .filter(p => p.weight > 0).sort((a, b) => b.contribution - a.contribution),
  }
}

export interface MeasuredRisk {
  months: number
  /** Aylık getirilerin yıla çevrilmiş oynaklığı. */
  volatility: number | null
  sortino: number | null; calmar: number | null
  beta: { value: number; months: number } | null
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
  return {
    months: n,
    volatility: n > 2 ? Math.sqrt(rates.reduce((s, r) => s + (r - average) ** 2, 0) / (n - 1)) * Math.sqrt(12) : null,
    sortino: n >= 12 && downside > 0 ? (mean(year) - target) / downside * Math.sqrt(12) : null,
    calmar: n >= 12 && drop > 0 ? ((results.at(-1)!.index / results[0]!.index * (1 + rates[0]!)) ** (12 / n) - 1) / drop : null,
    beta: pairs.length >= 12 && spread > 0 ? { value: pairs.reduce((s, p) => s + (p[1] - mx) * (p[0] - my), 0) / spread, months: pairs.length } : null,
  }
}

const SOURCE: Record<string, string> = {
  'ETF USD MM': 'ETF', 'USA Stocks': 'ABD hissesi', 'BIST 100': 'BIST', 'Managed Fund': 'Fon', 'Money Market': 'Para piyasası',
  'US Treasury Bond': 'Tahvil', Commodities: 'Emtia', Crypto: 'Kripto', Cash: 'Nakit',
}
/** Portfoy.html'in riskModel.json dosyası. Mülk alınmaz; dosyada olmayan sınıflar eldeki plandan kalmaz. */
export function readRiskModel(text: string, now: number): RiskPlan {
  let raw: { riskFreeRatePct?: unknown; assets?: Array<{ name: string; expectedReturn: number; risk: number }>; correlationMatrix?: number[][] }
  try { raw = JSON.parse(text) } catch { throw new Error('Dosya okunamadı.') }
  const { assets, correlationMatrix: matrix, riskFreeRatePct } = raw
  if (!Array.isArray(assets) || !Array.isArray(matrix) || typeof riskFreeRatePct !== 'number') throw new Error('Bu bir riskModel.json dosyası değil.')
  const kept = assets.flatMap((a, i) => SOURCE[a.name] ? [{ i, name: SOURCE[a.name]!, expected: a.expectedReturn / 100, risk: a.risk / 100 }] : [])
  return {
    id: 'risk', riskFree: riskFreeRatePct / 100, updatedAt: now,
    classes: kept.map(({ name, expected, risk }) => ({ name, expected, risk })),
    correlation: kept.map(a => kept.map(b => matrix[a.i]![b.i]!)),
  }
}
