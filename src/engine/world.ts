import market from '../data/market.json'
import { usCpi } from './cpi'
import { trCpi, usdTryRates } from './market'
import { shiftMonth } from './months'
import type { Unit } from './positions'

type Series = Readonly<Record<string, number>>
const gold = market.gold as Series, sp500 = market.sp500 as Series, eurUsd = market.eurUsd as Series, oldRates = market.usdTry as Series, oldUs = market.usCpi as Series, oldTr = market.trCpi as Series
/** Bir ons kaç gram. */
export const OUNCE = 31.1034768
export const FIRST_MONTH = '1993-01'
/** Bitcoin'in son gün sonu fiyatı, dolar. */
export const bitcoin: { date: string; usd: number } = market.bitcoin
export const lastGoldMonth = Object.keys(gold).at(-1)!

/** Bir ons altının ay ortalaması, dolar. */
export const goldOunce = (month: string) => gold[month] ?? null
/** Bir euro kaç dolar, ay sonu. */
export const euro = (month: string) => eurUsd[month] ?? null
/** 1993'ten beri aylık ortalama USD/TL; eski yıllar FRED, 2020'den sonrası TCMB. */
export const longUsdTry = (month: string) => usdTryRates[month]?.average ?? oldRates[month] ?? null
export const longUsCpi = (month: string) => usCpi(month)?.value ?? oldUs[month] ?? null
const joint = '2019-12', step = oldTr[joint]! / trCpi(joint)!.value
/** 1993'ten beri TÜFE; iki seri Aralık 2019'da aynı değere oturtulur. */
export function longTrCpi(month: string) {
  if (month <= joint) return oldTr[month] ?? null
  const now = trCpi(month)
  return now ? now.value * step : null
}
/** Bir gram altının ay ortalaması. */
export function goldGram(month: string, unit: Unit): number | null {
  const ounce = goldOunce(month), rate = unit === 'TRY' ? longUsdTry(month) : 1
  return ounce && rate ? ounce / OUNCE * rate : null
}

const change = (value: (month: string) => number | null) => (month: string) => { const now = value(month), before = value(shiftMonth(month, -1)); return now && before ? now / before - 1 : null }
/** S&P 500'ün ay sonundan ay sonuna değişimi; temettü sayılmaz. */
export const sp500Change = change(m => sp500[m] ?? null)
export const goldChange = change(goldOunce)
/** S&P 500'ün o günkü yaklaşık değeri: iki ay sonu arası düz çizgi. Yayınlanan son aydan sonrası o ayın değeridir. */
export function sp500At(date: string): number | null {
  const month = date.slice(0, 7), before = sp500[shiftMonth(month, -1)], after = sp500[month]
  if (!before) return Object.values(sp500).at(-1)! && month > Object.keys(sp500).at(-1)! ? Object.values(sp500).at(-1)! : null
  if (!after) return before
  const days = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate()
  return before + (after - before) * Number(date.slice(8)) / days
}
export const sp500Last = Object.keys(sp500).at(-1)!
/** Ata altındaki saf altın, gram: 7,216 gram, binde 916,6. */
export const ATA_GRAMS = 7.216 * 0.9166

export function monthRange(from: string, to: string) {
  const list: string[] = []
  for (let m = from; m <= to; m = shiftMonth(m, 1)) list.push(m)
  return list
}

export interface GoldMonth { month: string; price: number; grams: number; cost: number; value: number }
/** Her ay aynı tutarla altın alınsaydı. Fiyatı bilinmeyen ay atlanır. */
export function monthlyGold(from: string, to: string, monthly: number, price: (month: string) => number | null): GoldMonth[] {
  let grams = 0, cost = 0
  return monthRange(from, to).flatMap(month => {
    const p = price(month)
    if (!p) return []
    grams += monthly / p; cost += monthly
    return [{ month, price: p, grams, cost, value: grams * p }]
  })
}

export interface FairRate { month: string; actual: number; fair: number }
/** Başlangıç ayındaki kur iki ülkenin enflasyon farkı kadar artsaydı. İki endeks de yayınlanmış son aya kadar gider. */
export function fairRates(from: string): FairRate[] {
  const rate = longUsdTry(from), tr = longTrCpi(from), us = longUsCpi(from)
  if (!rate || !tr || !us) return []
  return monthRange(from, Object.keys(usdTryRates).sort().at(-1)!).flatMap(month => {
    const actual = longUsdTry(month), t = longTrCpi(month), u = longUsCpi(month)
    return actual && t && u ? [{ month, actual, fair: rate * (t / tr) / (u / us) }] : []
  })
}
export interface RateYear { year: string; month: string; turkey: number | null; america: number | null; actual: number; fair: number; balance: number | null }
/** Her yılın son yayınlanan ayı. Enflasyon bir yıl öncesine göredir. */
export function rateYears(list: FairRate[]): RateYear[] {
  const years = new Map(list.map(r => [r.month.slice(0, 4), r]))
  return [...years].map(([year, r]) => ({ year, ...r, turkey: yearlyRise(longTrCpi, r.month), america: yearlyRise(longUsCpi, r.month), balance: (market.currentAccount as Series)[year] ?? null }))
}

export interface Fit { slope: number; at: (x: number) => number }
/** En küçük kareler doğrusu; x, ilk değerden bu yana geçen adım. */
export function linearFit(values: number[]): Fit | null {
  const n = values.length
  if (n < 2) return null
  const mx = (n - 1) / 2, my = values.reduce((a, b) => a + b, 0) / n
  const slope = values.reduce((s, v, i) => s + (i - mx) * (v - my), 0) / values.reduce((s, _, i) => s + (i - mx) ** 2, 0)
  return { slope, at: x => my + slope * (x - mx) }
}
/** Bir yıl öncesine göre fiyat artışı. */
export function yearlyRise(value: (month: string) => number | null, month: string) { const now = value(month), before = value(shiftMonth(month, -12)); return now && before ? now / before - 1 : null }
/** Son yayınlanan TÜFE ayı. */
export const lastTrMonth = Object.keys(usdTryRates).sort().findLast(m => trCpi(m) && !trCpi(m)!.estimated)!

export interface BreakEven { days: number; gain: number; rate: number; rise: number }
/** Mevduatın vade sonunda doların önünde kalması için kurun aşmaması gereken yer. Faiz basittir, stopaj faizden kesilir. */
export function depositBreakEven(annual: number, tax: number, usdTry: number, days: number): BreakEven {
  const gain = annual * days / 365 * (1 - tax)
  return { days, gain, rate: usdTry * (1 + gain), rise: gain }
}

const homes = market.homes as Record<'turkey' | 'turkeyReal' | 'america', Series>
export const lastHomeQuarter = Object.keys(homes.turkey).sort().at(-1)!, firstHomeQuarter = Object.keys(homes.turkey).sort()[0]!
export interface HomeGrowth { years: number; nominal: number; real: number; usd: number; america: number | null; americaReal: number | null }
/** Türkiye ve ABD ev fiyatlarının yıllık ortalama artışı. Dolar karşılığı, çeyreğin son ayının ortalama kuruyladır. */
export function homeGrowth(years: number): HomeGrowth | null {
  const from = shiftMonth(lastHomeQuarter, -12 * years), pace = (a: number | null | undefined, b: number | null | undefined) => a && b ? (b / a) ** (1 / years) - 1 : null
  const nominal = pace(homes.turkey[from], homes.turkey[lastHomeQuarter]), real = pace(homes.turkeyReal[from], homes.turkeyReal[lastHomeQuarter]), rate = pace(longUsdTry(from), longUsdTry(lastHomeQuarter))
  if (nominal === null || real === null || rate === null) return null
  const america = pace(homes.america[from], homes.america[lastHomeQuarter]), prices = pace(longUsCpi(from), longUsCpi(lastHomeQuarter))
  return { years, nominal, real, usd: (1 + nominal) / (1 + rate) - 1, america, americaReal: america === null || prices === null ? null : (1 + america) / (1 + prices) - 1 }
}
