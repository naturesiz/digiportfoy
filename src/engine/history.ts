import type { CashMonth } from './cashflow'
import { shiftMonth, type MonthResult } from './months'
import { cashFlows, compound, xirr } from './performance'
import type { Account } from './types'

/** Servetin açılıştan kapanışa basamakları; `value`ların toplamı kapanışı verir. */
export interface Step { label: string; kind: 'total' | 'flow' | 'result'; value: number }

/** Dönemin açılışı, eklenen ve çekilen para, sınıf sınıf kâr ve kapanış. Mülk toplama girmez. */
export function wealthSteps(list: MonthResult[], accounts: Account[], excluded: ReadonlySet<string>): Step[] {
  const first = list[0], last = list.at(-1)
  if (!first || !last) return []
  const names = new Map(accounts.map(a => [a.id, a.assetClass])), classes = new Map<string, number>()
  for (const r of list) for (const row of r.rows) {
    if (excluded.has(row.accountId)) continue
    const name = names.get(row.accountId) ?? 'Diğer'
    classes.set(name, (classes.get(name) ?? 0) + row.result)
  }
  const added = list.reduce((s, r) => s + r.contribution, 0), taken = list.reduce((s, r) => s + r.withdrawal, 0)
  const steps: Step[] = [
    { label: 'Eklenen para', kind: 'flow', value: added }, { label: 'Çekilen para', kind: 'flow', value: -taken },
    ...[...classes].map(([label, value]) => ({ label, kind: 'result' as const, value })).sort((a, b) => b.value - a.value),
  ]
  // Araya giren eksik ay ya da sonradan eklenen açılış, basamakların toplamıyla kapanışı ayırabilir; fark gizlenmez.
  steps.push({ label: 'Açıklanamayan fark', kind: 'flow', value: last.close - first.open - steps.reduce((s, x) => s + x.value, 0) })
  return [{ label: 'Başlangıç', kind: 'total', value: first.open }, ...steps.filter(s => Math.abs(s.value) >= 0.5), { label: 'Bitiş', kind: 'total', value: last.close }]
}

export interface Growth { key: string; open: number; close: number; /** Maaştan artıp portföye giren, dışarıdan eklenen (eksi: çekilen) ve yatırımın getirdiği. */ saving: number; outside: number; result: number; gap: number; months: number }
/** Portföyün ay ay ya da yıl yıl hangi kaynaktan büyüdüğü. Maaşı yazılmamış ayda giren paranın tamamı dışarıdan sayılır. */
export function growth(results: MonthResult[], by: 'month' | 'year'): Growth[] {
  const list: Growth[] = []
  for (const r of results) {
    const key = by === 'year' ? r.month.slice(0, 4) : r.month, net = r.contribution - r.withdrawal, { salary, expenses } = r.record
    const saving = salary === null || expenses === null ? 0 : salary - expenses, last = list.at(-1), own = last?.key === key ? last : { key, open: last?.close ?? r.open, close: 0, saving: 0, outside: 0, result: 0, gap: 0, months: 0 }
    if (own !== last) list.push(own)
    own.saving += saving; own.outside += net - saving; own.result += r.result; own.close = r.close; own.months++
    own.gap = own.close - own.open - own.saving - own.outside - own.result
  }
  return list
}

/** Yalnız başlangıç parası ve sonradan eklenenler; üstü yatırımın kazandırdığıdır. */
export function contributionBase(results: MonthResult[]) {
  let sum = results[0]?.open ?? 0
  return results.map(r => sum += r.contribution - r.withdrawal)
}

/** Aralıksız ve oranı bilinen `size` aylık pencereler. */
function windows(results: MonthResult[], size: number) {
  return results.flatMap((r, i) => {
    const list = results.slice(i - size + 1, i + 1)
    return i < size - 1 || compound(list) === null ? [] : [{ month: r.month, list, rates: list.map(x => x.rate!) }]
  })
}
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length
const deviation = (v: number[]) => { const m = mean(v); return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)) }

/** Son `size` ayın getirilerinden yıllık oynaklık. */
export const rollingVolatility = (results: MonthResult[], size: number) =>
  windows(results, size).map(w => ({ month: w.month, value: deviation(w.rates) * Math.sqrt(12) }))

/** Son 12 ayda risksiz oranın üstündeki getiri ÷ oynaklık, yıllık. */
export function rollingSharpe(results: MonthResult[], riskFree: number) {
  const target = (1 + riskFree) ** (1 / 12) - 1
  return windows(results, 12).flatMap(w => { const d = deviation(w.rates); return d > 1e-9 ? [{ month: w.month, value: (mean(w.rates) - target) / d * Math.sqrt(12) }] : [] })
}
/** Her ayın sonunda, önceki 12 ayın parayla ağırlıklı yıllık getirisi. */
export const rollingXirr = (results: MonthResult[]) => new Map(windows(results, 12).map(w => [w.month, xirr(cashFlows(w.list))]))

export interface Drawdown {
  /** Düşüşten önceki son zirve ayı; kayıt başlamadan önceyse null. */
  peak: string | null
  bottom: string; depth: number
  /** Zirveye yeniden ulaşılan ay; hâlâ altındaysa null. */
  recovered: string | null
  /** Zirvenin altında geçen ay sayısı. */
  months: number
}
/** Zirvenin altında geçen dönemler, eskiden yeniye. */
export function drawdowns(results: MonthResult[]): Drawdown[] {
  const list: Drawdown[] = []
  let current: Drawdown | null = null
  for (const [i, r] of results.entries()) {
    if (r.drawdown < -1e-9) {
      current ??= { peak: results[i - 1]?.month ?? null, bottom: r.month, depth: 0, recovered: null, months: 0 }
      current.months++
      if (r.drawdown < current.depth) { current.depth = r.drawdown; current.bottom = r.month }
    } else if (current) { list.push({ ...current, recovered: r.month }); current = null }
  }
  return current ? [...list, current] : list
}

export interface Frequency {
  months: number; losses: number
  averageGain: number | null; averageLoss: number | null
  /** Arka arkaya en uzun kayıp. */
  streak: number
  /** Aylık getirinin ortalaması ve gerçek ortalamanın %95 olasılıkla kaldığı aralığın yarısı. */
  mean: number; margin: number | null
}
export function lossFrequency(results: MonthResult[]): Frequency | null {
  const rates = results.flatMap(r => r.rate === null ? [] : [r.rate]), n = rates.length
  if (!n) return null
  const gains = rates.filter(r => r >= 0), losses = rates.filter(r => r < 0), df = n - 1
  let run = 0, streak = 0
  for (const r of results) { run = r.rate !== null && r.rate < 0 ? run + 1 : 0; streak = Math.max(streak, run) }
  // Student t dağılımının %97,5 noktası; altı aydan sonra yüzde birden az sapar.
  const t = 1.96 + 2.37 / df + 2.8 / df ** 2
  return {
    months: n, losses: losses.length, streak, mean: mean(rates), margin: n >= 6 ? t * deviation(rates) / Math.sqrt(n) : null,
    averageGain: gains.length ? mean(gains) : null, averageLoss: losses.length ? mean(losses) : null,
  }
}

export interface Warning { label: string; state: 'ok' | 'warn' | 'unknown'; text: string }
interface Signals { results: MonthResult[]; cash: CashMonth[]; score: number[]; /** Ay sonu dolar kuru. */ rate: (month: string) => number | null; percent: (v: number) => string; name: (month: string) => string }

/** Bakılması gereken işaretler. Eşikler eski programın kurallarıdır; hiçbiri tek başına karar değildir. */
export function warnings({ results, cash, score, rate, percent, name }: Signals): Warning[] {
  const last = results.at(-1)
  if (!last) return []
  const rule = (label: string, warn: boolean | null, text: string): Warning => ({ label, state: warn === null ? 'unknown' : warn ? 'warn' : 'ok', text })
  const two = results.slice(-2), pair = cash.slice(-2), three = cash.slice(-3), known = two.length === 2 && two.every(r => r.rate !== null)
  const year = results.slice(-12), growth = year.length === 12 ? compound(year) : null
  const trend = score.length >= 3 ? mean(score.slice(-3)) : null
  const now = rate(last.month), before = rate(shiftMonth(last.month, -3)), move = now && before ? now / before - 1 : null
  const over = three.filter(m => m.expenses > m.salary * 0.42).length
  return [
    rule('Yatırım iki ay üst üste kaybettirdi', known ? two.every(r => r.rate! < 0) : null, known ? two.map(r => `${name(r.month)} ${percent(r.rate!)}`).join(', ') : 'Arka arkaya iki ay gerekiyor'),
    rule('Maaş iki ay üst üste gideri karşılamadı', pair.length === 2 ? pair.every(m => m.saving < 0) : null, pair.length === 2 ? `Son iki ayda maaştan artan pay ${percent(pair.reduce((s, m) => s + m.saving, 0) / Math.max(1, pair.reduce((s, m) => s + m.salary, 0)))}` : 'Maaşı ve gideri yazılmış iki ay gerekiyor'),
    rule('Gider üç aydır maaşın %42’sini aşıyor', three.length === 3 ? over === 3 : null, three.length === 3 ? `Son üç ayın ${over} tanesinde aştı` : 'Maaşı ve gideri yazılmış üç ay gerekiyor'),
    rule('Yeni skorun üç aylık ortalaması 5’in altında', trend === null ? null : trend < 5, trend === null ? 'Yeni skor için yedi ay gerekiyor' : `Ortalama ${trend.toFixed(1).replace('.', ',')}`),
    rule('Yatırım son 12 ayda %5’ten az kazandırdı', growth === null ? null : growth < 0.05, growth === null ? 'Arka arkaya 12 ay gerekiyor' : `Son 12 ay ${percent(growth)}`),
    rule('Portföy zirvesinin %10’dan fazla altında', last.drawdown < -0.1, last.drawdown < -1e-9 ? `Zirveden ${percent(last.drawdown)}` : 'Zirvede'),
    rule('Dolar üç ayda %20’den fazla oynadı', move === null ? null : Math.abs(move) > 0.2, move === null ? 'Üç ay önceki kur yok' : `Üç ayda ${percent(move)}`),
  ]
}

export interface Opening { label: string; state: Warning['state']; text: string; then: string }
/** Olumlu işaretler ve her birinde ne yapılabileceği. `cash` hemen kullanılabilecek para, `loanRate` ev planındaki aylık faiz. */
export function openings({ results, score, liquid, loanRate, money, percent }: { results: MonthResult[]; score: number[]; liquid: number; loanRate: number | null; money: (v: number) => string; percent: (v: number) => string }): Opening[] {
  const last = results.at(-1)
  if (!last) return []
  const mean = (list: number[]) => list.reduce((s, v) => s + v, 0) / list.length
  const spent = results.slice(-12).flatMap(r => r.record.expenses ?? []), need = spent.length ? mean(spent) * 3 : null
  const extra = growth([last], 'month')[0]!.outside, quarters = score.length >= 6 ? [mean(score.slice(-6, -3)), mean(score.slice(-3))] : null
  const rule = (label: string, on: boolean | null, text: string, then: string): Opening => ({ label, state: on === null ? 'unknown' : on ? 'ok' : 'warn', text, then })
  return [
    rule('Üç aylık gider hazırda', need === null ? null : liquid >= need, need === null ? 'Gider yazılmamış' : `Hazırdaki ${money(liquid)}, üç aylık gider ${money(need)}`, 'Hazırsa peşinat ya da yatırım için ayırdığın payı büyütebilirsin.'),
    rule('Bu ay dışarıdan para geldi', extra > 1, extra > 1 ? `${money(extra)} geldi` : 'Maaştan artan dışında ekleme yok', 'Önce üç aylık gideri tamamla, kalanı peşinata ayır.'),
    rule('Piyasa %5’ten fazla geriledi', last.drawdown < -0.05, last.drawdown < -1e-9 ? `Zirveden ${percent(last.drawdown)}` : 'Zirvede', 'Peşinat parasına dokunmadan parça parça alım düşünülebilir.'),
    rule('Yeni skor iki çeyrektir 6,5’in üstünde', quarters === null ? null : quarters.every(q => q >= 6.5), quarters === null ? 'Altı aylık skor gerekiyor' : `Çeyrek ortalamaları ${quarters.map(q => q.toFixed(1).replace('.', ',')).join(' ve ')}`, 'Gidişat iyi demektir; tek başına daha çok risk almak için neden değildir.'),
    rule('Aylık kredi faizi %2 ya da altında', loanRate === null ? null : loanRate <= 0.02, loanRate === null ? 'Ev planında faiz yok' : `Ev planındaki faiz %${(loanRate * 100).toFixed(2).replace('.', ',')}`, 'Ev alım tarihi öne gelebilir; Ev sayfasına yeni faizi yazıp bak.'),
  ]
}

/** Her ay, zirvenin altında arka arkaya kaçıncı ay olduğu; zirvede 0. */
export function monthsUnder(results: MonthResult[]) {
  let months = 0
  return results.map(r => ({ month: r.month, months: months = r.drawdown < -1e-9 ? months + 1 : 0 }))
}

export interface OddMonth { month: string; text: string }
/** Eksik ya da alışılmadık aylar: yazım yanlışı mı, gerçekten böyle miydi diye bakmak için. Yeniden eskiye. */
export function oddMonths(results: MonthResult[], percent: (v: number) => string): OddMonth[] {
  const rates = results.flatMap(r => r.rate ?? []), mean = rates.reduce((a, b) => a + b, 0) / Math.max(1, rates.length)
  const sd = rates.length > 11 ? Math.sqrt(rates.reduce((s, v) => s + (v - mean) ** 2, 0) / (rates.length - 1)) : Infinity
  return results.flatMap((r, i) => {
    const { salary, expenses } = r.record, list: string[] = [...new Set(r.issues)]
    if (salary === null || expenses === null) list.push(salary === expenses ? 'Maaş ve gider yazılmamış' : salary === null ? 'Maaş yazılmamış' : 'Gider yazılmamış')
    else if (expenses > salary) list.push('Gider maaşı aşmış')
    const before = results.slice(Math.max(0, i - 12), i).flatMap(x => x.record.expenses ?? []).sort((a, b) => a - b), middle = before[before.length >> 1]
    if (expenses !== null && middle && before.length >= 6 && expenses > middle * 1.75) list.push('Gider, önceki 12 ayın ortasının çok üstünde')
    if (r.rate !== null && Math.abs(r.rate - mean) > 2.5 * sd) list.push(`Getiri ${percent(r.rate)}, öteki aylardan çok farklı`)
    return list.map(text => ({ month: r.month, text }))
  }).reverse()
}
