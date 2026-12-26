import { monthlyRate } from './finance'

/**
 * Monte Carlo: portföyün binlerce olası yolu. Her ay rastgele bir getiri çekilir; yıllık ortalama ve oynaklık
 * varsayımdaki gibidir. Aynı başlangıç sayısı hep aynı yolları verir, böylece iki varsayım karşılaştırılabilir.
 */
export interface SimulationInput {
  start: number
  /** Toplam ay ve emekliliğe kadar geçen ay; emeklilik yoksa ikisi eşittir. */
  months: number; retireAt: number
  /** `i`. ayda (1'den başlar) portföye eklenen. Emeklilikte kullanılmaz. */
  contribution: (i: number) => number
  /** Bütün aylarda katkı ve harcama dışında giren ya da çıkan para, örneğin evin peşinatı. */
  extra?: (i: number) => number
  /** Emeklilikte aylık harcama ve `i`. ayda bağlanmış olan emekli maaşı. */
  spend: number; pension: (i: number) => number
  /** Sonda kalması istenen tutar. */
  reserve: number
  annual: number; volatility: number
  /** Emeklilikteki yıllık getiri; verilmezse aynıdır. */
  annualAfter?: number
  paths: number; seed: number
  /** Verilirse her yıl kaç yolun bu tutara ulaştığı sayılır. */
  target?: number
}
export interface Simulation {
  /** Aşağıdaki dizilerin ayları: her yıl, emeklilik ayı ve son ay. */
  at: number[]
  p5: number[]; p25: number[]; p50: number[]; p75: number[]; p95: number[]
  /** Başlangıç ve katkıların toplamı, evden çıkan düşülmüş; emeklilikte artmaz. */
  principal: number[]
  /** O ayda parası bitmemiş yolların payı. */
  alive: number[]
  /** O ayda `target` tutarına ulaşmış yolların payı. */
  reached: number[]
  /** Planın sonuna yeten ve istenen tutarı bırakan yolların payı. */
  success: number
  /** Emeklilik ayındaki portföyler, küçükten büyüğe. */
  retired: Float64Array
  /** Emeklilik ayında yatırılandan az kalan yolların payı. */
  belowPrincipal: number
  /** Her yolun sonuna kadar dayandığı en yüksek aylık harcama, küçükten büyüğe. Emeklilik yoksa boş. */
  spendable: Float64Array
  /** Emekliliğe kadar, katkılar sayılmadan görülen en derin düşüş. */
  drawdown: { average: number; median: number; worst: number }
  /** Emekliliğe kadar kayıpla kapanan yıllar. */
  badYears: { average: number; any: number; five: number }
  samples: number[][]
}

/** Tekrarlanabilir rastgele sayı üreteci (xorshift32). */
function random(seed: number) {
  let s = seed >>> 0 || 0x9e3779b9
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0
    return s / 0x100000000
  }
}
/** Sıralı dizide yüzdelik; ara değer hesaplanmaz. */
export const quantile = (sorted: ArrayLike<number>, q: number) => sorted[Math.max(0, Math.min(sorted.length - 1, Math.round(q * (sorted.length - 1))))] ?? 0
/** Sıralı dizide `limit` ya da üstünde olanların payı. */
export function shareAtLeast(sorted: ArrayLike<number>, limit: number) {
  let low = 0, high = sorted.length
  while (low < high) { const mid = (low + high) >> 1; if (sorted[mid]! < limit) low = mid + 1; else high = mid }
  return sorted.length ? (sorted.length - low) / sorted.length : 0
}

const SAMPLES = 40

export function simulate(input: SimulationInput): Simulation {
  const { start, months, retireAt, spend, reserve, volatility, seed } = input
  const paths = Math.max(1, Math.round(input.paths))
  const drift = monthlyLog(input.annual) - volatility ** 2 / 24, driftAfter = monthlyLog(input.annualAfter ?? input.annual) - volatility ** 2 / 24, sigma = volatility / Math.sqrt(12)
  const flow = new Float64Array(months + 1), pension = new Float64Array(months + 1), principalAt = new Float64Array(months + 1)
  principalAt[0] = Math.max(0, start)
  for (let i = 1; i <= months; i++) {
    const extra = input.extra?.(i) ?? 0
    if (i <= retireAt) { flow[i] = input.contribution(i) + extra; principalAt[i] = Math.max(0, principalAt[i - 1]! + flow[i]!) }
    else { const own = input.pension(i); pension[i] = own + extra; flow[i] = extra - Math.max(0, spend - own); principalAt[i] = principalAt[i - 1]! }
  }
  const at: number[] = []
  for (let i = 0; i <= months; i++) if (i % 12 === 0 || i === retireAt || i === months) at.push(i)
  const slot = new Int32Array(months + 1).fill(-1)
  at.forEach((m, k) => { slot[m] = k })

  const values = at.map(() => new Float64Array(paths)), alive = at.map(() => 0)
  const retired = new Float64Array(paths), spendable = new Float64Array(retireAt < months ? paths : 0), drops = new Float64Array(paths)
  const samples: number[][] = []
  let below = 0, good = 0, bad = 0, anyBad = 0, fiveBad = 0
  const next = random(seed)
  let spare = 0, has = false
  for (let p = 0; p < paths; p++) {
    const keep = p < SAMPLES ? [] as number[] : null
    let value = Math.max(0, start), index = 1, peak = 1, drop = 0, yearStart = 1, losses = 0
    // Harcamasız büyüyen para ve ayda 1 dolar harcamanın bugüne kadarki bedeli: oranları en yüksek harcamayı verir.
    let free = 0, cost = 0, limit = Infinity, dead = start < 0
    values[0]![p] = value; if (!dead) alive[0]!++; keep?.push(value)
    if (retireAt === 0) { retired[p] = value; free = value }
    for (let i = 1; i <= months; i++) {
      let z = spare
      if (has) has = false
      else {
        const radius = Math.sqrt(-2 * Math.log(Math.max(1e-12, next()))), angle = 2 * Math.PI * next()
        z = radius * Math.cos(angle); spare = radius * Math.sin(angle); has = true
      }
      const growth = Math.exp((i <= retireAt ? drift : driftAfter) + sigma * z)
      if (!dead) value = value * growth + flow[i]!
      // Emeklilikten önce para yalnız ev yüzünden eksiye düşebilir; o yol da orada biter.
      if (value <= 0) { if (value < 0 || i > retireAt) dead = true; value = 0 }
      if (i <= retireAt) {
        index *= growth
        if (index > peak) peak = index; else drop = Math.max(drop, 1 - index / peak)
        if (i % 12 === 0) { if (index < yearStart) losses++; yearStart = index }
        if (i === retireAt) { retired[p] = value; free = value; if (dead) limit = 0 }
      } else {
        free = free * growth + pension[i]!; cost = cost * growth + 1
        limit = Math.min(limit, (free - (i === months ? reserve : 0)) / cost)
      }
      const k = slot[i]!
      if (k >= 0) { values[k]![p] = value; if (!dead) alive[k]!++; keep?.push(value) }
    }
    if (retired[p]! < principalAt[retireAt]!) below++
    if (!dead && value >= reserve) good++
    if (spendable.length) spendable[p] = Math.max(0, limit)
    drops[p] = drop; bad += losses
    if (losses) anyBad++
    if (losses >= 5) fiveBad++
    if (keep) samples.push(keep)
  }
  for (const list of [...values, retired, spendable, drops]) list.sort()
  const line = (q: number) => values.map(v => quantile(v, q))
  return {
    at, p5: line(0.05), p25: line(0.25), p50: line(0.5), p75: line(0.75), p95: line(0.95),
    principal: at.map(i => principalAt[i]!), alive: alive.map(n => n / paths),
    reached: input.target === undefined ? [] : values.map(v => shareAtLeast(v, input.target!)), success: good / paths,
    retired, belowPrincipal: below / paths, spendable,
    drawdown: { average: drops.reduce((s, v) => s + v, 0) / paths, median: quantile(drops, 0.5), worst: quantile(drops, 1) },
    badYears: { average: bad / paths, any: anyBad / paths, five: fiveBad / paths }, samples,
  }
}
const monthlyLog = (annual: number) => Math.log1p(monthlyRate(annual))

/** Sütun grafik için aralıklar; en üst %1 tek sütunda toplanır ki kuyruk grafiği ezmesin. */
export function histogram(sorted: Float64Array, count = 16) {
  const low = sorted[0] ?? 0, high = quantile(sorted, 0.99), step = (high - low) / count
  if (!(step > 0)) return []
  return Array.from({ length: count }, (_, i) => {
    const from = low + step * i, to = i === count - 1 ? Infinity : from + step
    return { from, to, share: shareAtLeast(sorted, from) - (to === Infinity ? 0 : shareAtLeast(sorted, to)) }
  })
}
