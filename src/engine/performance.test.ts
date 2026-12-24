import { cpiLookup, lastCpiMonth, usCpi } from './cpi'
import { computeMonths, shiftMonth } from './months'
import { lastTwelve, performance, rollingYear, xirr } from './performance'
import { v6Label, v6Scores } from './scoreV6'
import type { Month } from './types'

// Girdiler uydurmadır. Beklenen değerler formüllerin ayrı bir yazımıyla (Python) bulundu.
const CLOSE = [10300, 10900, 11150, 12100, 12000, 12900, 13500, 13350, 14400, 15100, 15000, 16100, 16500, 17300]
const NET = [200, 300, 300, 500, 300, 400, 400, -500, 700, 300, 300, 600, 200, 300]
const EXPENSES = [600, 620, 580, 700, 610, 650, 640, 700, 630, 660, 900, 640, 650, 670]
const months = CLOSE.map((close, i): Month => ({
  month: shiftMonth('2025-01', i), usdTry: null, prices: [], salary: 1000, expenses: EXPENSES[i]!, statedReturn: null, note: '', updatedAt: 0,
  rows: [{ accountId: 'a', open: i ? null : 10000, contribution: Math.max(NET[i]!, 0), withdrawal: Math.max(-NET[i]!, 0), transfer: 0, close }],
}))
const results = computeMonths(months)
const steady = cpiLookup(Object.fromEntries(Array.from({ length: 15 }, (_, i) => [shiftMonth('2024-12', i), 100 * 1.003 ** i])))

describe('performans', () => {
  it('toplam, yıllık ve para ağırlıklı getiriyi bulur', () => {
    const p = performance(results, steady)!
    expect(p).toMatchObject({ from: '2025-01', to: '2026-02', months: 14 })
    expect(p.total).toBeCloseTo(0.24300352354859545, 10)
    expect(p.annual).toBeCloseTo(0.2049702049924358, 10)
    expect(p.xirr).toBeCloseTo(0.21419192403517096, 10)
  })
  it('enflasyonu düşer', () => {
    const real = performance(results, steady)!.real!
    expect(real).toMatchObject({ to: '2026-02', months: 14, estimated: [] })
    expect(real.total).toBeCloseTo(0.19195345673866626, 10)
    expect(real.xirr).toBeCloseTo(0.17113848795393205, 10)
  })
  it('son 12 ayı ve her ayın geriye dönük yılını verir', () => {
    expect(performance(lastTwelve(results)!, steady)!.total).toBeCloseTo(0.19705656868330035, 10)
    expect(rollingYear(results).map(r => r.month)).toEqual(['2025-12', '2026-01', '2026-02'])
    expect(rollingYear(results).at(-1)!.total).toBeCloseTo(0.19705656868330035, 10)
    expect(lastTwelve(results.slice(0, 11))).toBeNull()
  })
  it('12 aydan kısa dönemi yıla çevirmez', () => {
    expect(performance(results.slice(0, 5), steady)).toMatchObject({ annual: null, xirr: null, real: { annual: null, xirr: null } })
  })
  it('arada eksik ay varsa sonuç uydurmaz', () => {
    const p = performance(computeMonths(months.filter(m => m.month !== '2025-06')), steady)!
    expect(p).toMatchObject({ total: null, annual: null, xirr: null })
    expect(rollingYear(computeMonths(months.filter(m => m.month !== '2025-06')))).toEqual([])
  })
  it('birden çok cevabı olabilecek akışa oran yazmaz', () => {
    const at = (y: number, value: number) => ({ date: new Date(Date.UTC(y, 0, 1)), month: `${y}-01`, value })
    expect(xirr([at(2024, -100), at(2025, 230), at(2026, -132)])).toBeNull()
    expect(xirr([at(2025, -100), at(2026, 110)])).toBeCloseTo(0.1, 12)
    expect(xirr([at(2025, 0), at(2026, 0)])).toBeNull()
  })
})

describe('enflasyon endeksi', () => {
  it('yayınlanmamış ayı iki komşusundan doldurur, son yayının ötesini tahmin etmez', () => {
    const cpi = cpiLookup({ '2025-09': 100, '2025-11': 121 })
    expect(cpi('2025-10')!.value).toBeCloseTo(110)
    expect(cpi('2025-10')!.estimated).toBe(true)
    expect([cpi('2025-08'), cpi('2025-12')]).toEqual([null, null])
  })
  it('enflasyonu henüz yayınlanmayan ayı reel hesaba katmaz', () => {
    const early = cpiLookup(Object.fromEntries(Array.from({ length: 13 }, (_, i) => [shiftMonth('2024-12', i), 100])))
    expect(performance(results, early)!.real).toMatchObject({ to: '2025-12', months: 12, inflation: 0 })
  })
  it('paketteki veri kesintisizdir', () => {
    for (let m = '2015-01'; m <= lastCpiMonth; m = shiftMonth(m, 1)) expect(usCpi(m)?.estimated, m).toBe(m === '2025-10')
  })
})

describe('skor v6', () => {
  const scores = v6Scores(results)
  it('yedinci aydan başlar ve Portfoy.html formülünü verir', () => {
    expect(scores[0]!.month).toBe('2025-07')
    const expected = [4.440294457844174, 4.223309440047765, 5.204316389686565, 5.048922167534977, 2.8109788963950653, 5.4114693645226515, 4.601891549704097, 4.9992621978908325]
    scores.forEach((s, i) => expect(s.score).toBeCloseTo(expected[i]!, 10))
    expect(scores).toHaveLength(expected.length)
    expect(scores.at(-1)!.average).toBeCloseTo(5.004207704039193, 10)
    expect(scores.at(-1)!.parts.invest).toBeCloseTo(2.1680008273632407, 10)
    expect(v6Label(scores.at(-1)!.score)).toBe('Zayıf')
  })
  it('gideri yazılmamış ayda ve sonrasında yeniden birikim bekler', () => {
    const gap = v6Scores(computeMonths(months.map(m => m.month === '2025-08' ? { ...m, expenses: null } : m)))
    expect(gap.map(s => s.month)).toEqual(['2025-07'])
  })
})
