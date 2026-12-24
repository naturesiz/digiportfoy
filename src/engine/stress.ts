import { PROPERTY, type Account } from './types'
import type { MonthResult } from './months'
import type { Unit } from './positions'

export interface Shock { label: string; hint: string; loss: number }
interface Scenario { label: string; hint: string; classes?: Record<string, number>; /** Doların TL karşısındaki artışı. */ dollar?: number }

const SCENARIOS: Scenario[] = [
  { label: 'Dolar %20 artarsa', hint: 'TL’deki varlıkların fiyatı hiç artmazsa', dollar: 0.20 },
  { label: 'BIST %30 düşerse', hint: 'BIST hisseleri', classes: { BIST: -0.30 } },
  { label: 'ABD hisseleri %25 düşerse', hint: 'ETF’ler sayılmaz', classes: { 'ABD hissesi': -0.25 } },
  { label: 'Kripto %50 düşerse', hint: 'Kripto hesapları', classes: { Kripto: -0.50 } },
  { label: 'Altın ve emtia %20 düşerse', hint: 'Emtia hesapları', classes: { Emtia: -0.20 } },
]
/** Son kapanıştaki tutarlarla her senaryonun, tutarların para birimindeki etkisi; hepsi aynı anda olursa son satır. */
export function stressTests(result: MonthResult, accounts: Account[], unit: Unit = 'USD'): Shock[] {
  const byId = new Map(accounts.map(a => [a.id, a]))
  const rows = result.rows.flatMap(r => { const a = byId.get(r.accountId); return a && a.assetClass !== PROPERTY && r.close > 0 ? [{ close: r.close, name: a.assetClass, tl: a.tlShare ?? 0 }] : [] })
  const effect = (r: typeof rows[number], s: Scenario) => (1 + (s.classes?.[r.name] ?? 0)) * (unit === 'USD' ? 1 - r.tl + r.tl / (1 + (s.dollar ?? 0)) : r.tl + (1 - r.tl) * (1 + (s.dollar ?? 0)))
  // TL bakışta doların artması kayıp değildir: ne listeye ne de en kötü duruma girer.
  const bad = SCENARIOS.map(scenario => ({ scenario, loss: rows.reduce((sum, r) => sum + r.close * (effect(r, scenario) - 1), 0) })).filter(s => s.loss < -0.5)
  const list = bad.map(({ scenario: { label, hint }, loss }) => ({ label, hint, loss }))
  if (list.length < 2) return list
  return [...list, { label: 'Hepsi aynı anda olursa', hint: 'En kötü durum', loss: rows.reduce((sum, r) => sum + r.close * (bad.reduce((p, s) => p * effect(r, s.scenario), 1) - 1), 0) }]
}
