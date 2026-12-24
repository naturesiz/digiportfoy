import type { TxType } from '../engine/types'

export const TYPE_NAMES: Record<TxType, string> = {
  buy: 'Alış', sell: 'Satış', snapshot: 'Devir', income: 'Temettü', deposit: 'Para girişi', withdraw: 'Para çıkışı', transfer: 'Transfer',
}
