import type { CashMonth } from './cashflow'
import type { MonthResult } from './months'
import { MEASURES, runwayMonths, scoreMonths, totalGrowth } from './scoreMap'

const month = (i: number) => `2025-${String(i + 1).padStart(2, '0')}`
const result = (i: number, open: number, close: number, own: number) => ({ month: month(i), open, close, result: own, record: { statedReturn: null } }) as MonthResult
const cash = (i: number, expenses: number) => ({ month: month(i), expenses, totalRate: 0.45, savingRate: 0.1 }) as CashMonth

it('ayın büyümesi katkılar dahil, getirisi hariçtir; eksik ay boş kalır', () => {
  const list = scoreMonths([result(0, 1000, 1100, 20), result(1, 1100, 1045, -55)], [cash(0, 100), cash(1, 110)], [], [])
  expect(list[0]).toMatchObject({ gain: 0.02, expense: null, old: null, v6: null })
  expect(list[0]!.growth).toBeCloseTo(0.1)
  expect(list[1]!.gain).toBeCloseTo(-0.05)
  expect(list[1]!.expense).toBeCloseTo(0.1)
})
it('renk hedefe göredir; gider artışında yön terstir', () => {
  const [row] = scoreMonths([result(0, 1000, 1100, 20)], [cash(0, 100)], [], []), by = (key: string) => MEASURES.find(m => m.key === key)!
  expect(by('total').tone(by('total').value(row!)!)).toBe(0)
  expect(by('saving').tone(by('saving').value(row!)!)).toBeLessThan(0)
  expect(by('expense').tone(0.2)).toBeLessThan(0)
  expect(by('expense').tone(-0.2)).toBeGreaterThan(0)
})
it('toplam büyüme ilk açılıştan, gider karşılığı 12 ardışık aydan hesaplanır', () => {
  const results = Array.from({ length: 13 }, (_, i) => result(i, 1000 + i * 100, 1100 + i * 100, 0)).slice(0, 12)
  expect(totalGrowth(results).at(-1)!.value).toBeCloseTo(1.2)
  expect(runwayMonths(results, results.map((_, i) => cash(i, 100)))).toEqual([{ month: '2025-12', value: 2200 / 1200 }])
  expect(runwayMonths(results, results.slice(1).map((_, i) => cash(i + 1, 100)))).toEqual([])
})
