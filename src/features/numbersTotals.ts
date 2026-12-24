import { parseInput } from '../engine/numbers'
import type { NumbersTotals } from '../engine/numbersCheck'

export type TypedTotals = Record<keyof NumbersTotals, string>
const blank: TypedTotals = { close: '', saving: '', result: '' }
export const checkKey = (month: string) => 'numbersCheck:' + month
export const savedTotals = (meta: ReadonlyMap<string, unknown>, month: string): TypedTotals => ({ ...blank, ...meta.get(checkKey(month)) as Partial<TypedTotals> | undefined })
export const readTotals = (t: TypedTotals): NumbersTotals => ({ close: parseInput(t.close), saving: parseInput(t.saving), result: parseInput(t.result) })
