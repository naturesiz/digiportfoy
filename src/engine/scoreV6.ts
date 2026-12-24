import { shiftMonth, type MonthResult } from './months'

/** Portfoy.html'deki skor v6. Hedef, ölçek ve ağırlıklar oradaki değerlerdir; burada yeniden ayarlanmaz. */
export const V6 = {
  /** Maaşın birikime ayrılan payı. */
  saving: { target: 0.40, scale: 0.130, weight: 0.45 },
  /** Yatırım getirisinin ay başı portföye oranı. */
  invest: { target: 0.0065, scale: 0.028, weight: 0.30 },
  /** Altı aylık ortanca giderin aylık artışı; düşük olan iyidir. */
  expense: { target: 0.002, scale: 0.032, weight: 0.25 },
  /** Bu ayın ağırlığı; kalanı altı aylık ortancadan gelir. */
  lambda: 0.60,
  window: 6,
} as const

const BANDS: Array<[number, string]> = [[8, 'Olağanüstü'], [6.5, 'Çok iyi'], [5, 'Hedefte'], [3.5, 'Zayıf'], [2, 'Bozulma']]
export const v6Label = (score: number) => BANDS.find(([min]) => score >= min)?.[1] ?? 'Kritik'

export interface V6Score { month: string; score: number; label: string; average: number | null; parts: { saving: number; invest: number; expense: number } }

/** Simetrik: hedefte 0,5; iki yönde de kırpılmaz. */
const symmetric = (x: number) => 0.5 + 0.5 * x / (1 + Math.abs(x))

function median(values: Array<number | null>): number | null {
  const list = values.filter(v => v !== null).sort((a, b) => a - b)
  if (list.length < V6.window || list.length !== values.length) return null
  return (list[Math.floor((list.length - 1) / 2)]! + list[Math.ceil((list.length - 1) / 2)]!) / 2
}

/** Eksiksiz yedi ay birikince başlar; takvimde ya da maaş ve giderde boşluk olursa yeniden birikir. */
export function v6Scores(results: MonthResult[]): V6Score[] {
  const list: V6Score[] = []
  const inputs = results.map((r, i) => {
    const { salary, expenses } = r.record
    const opening = i > 0 && shiftMonth(results[i - 1]!.month, 1) === r.month ? results[i - 1]!.close : 0
    return {
      expenses, saving: salary && expenses !== null ? (salary - expenses) / salary : null,
      invest: opening > 0 ? r.result / opening : null,
    }
  })
  results.forEach((r, i) => {
    if (i < V6.window || shiftMonth(results[i - V6.window]!.month, V6.window) !== r.month) return
    const window = (key: 'expenses' | 'saving' | 'invest', end: number) => median(inputs.slice(end - V6.window + 1, end + 1).map(x => x[key]))
    const now = inputs[i]!
    const saving = window('saving', i), invest = window('invest', i), base = window('expenses', i), before = window('expenses', i - 1)
    if (saving === null || invest === null || base === null || !before) return
    const blend = (value: number, usual: number) => V6.lambda * value + (1 - V6.lambda) * usual
    const part = (axis: { target: number; scale: number; weight: number }, value: number, direction = 1) =>
      10 * axis.weight * symmetric(direction * (value - axis.target) / axis.scale)
    const parts = {
      saving: part(V6.saving, blend(now.saving!, saving)),
      invest: part(V6.invest, blend(now.invest!, invest)),
      expense: part(V6.expense, base / before - 1, -1),
    }
    const score = parts.saving + parts.invest + parts.expense
    const recent = [shiftMonth(r.month, -2), shiftMonth(r.month, -1)].map(m => list.find(s => s.month === m)?.score)
    list.push({
      month: r.month, score, label: v6Label(score), parts,
      average: recent[0] === undefined || recent[1] === undefined ? null : (recent[0] + recent[1] + score) / 3,
    })
  })
  return list
}
