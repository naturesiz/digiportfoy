import { dateName, useData } from '../app/data'
import { Money } from '../components/ui'
import { plain, sign } from '../engine/numbers'
import { factor } from '../engine/positions'
import type { Transaction } from '../engine/types'
import { TYPE_NAMES } from './typeNames'

export function LedgerRow({ t, onOpen }: { t: Transaction; onOpen?: () => void }) {
  const { assets, accounts, unit, hidden } = useData()
  const asset = assets.find(a => a.id === t.assetId)
  const account = (id: string | null) => accounts.find(a => a.id === id)?.name ?? ''
  const detail = hidden ? '' : asset && t.type !== 'income' ? `${plain(t.quantity, 6)} × ${plain(t.price, 4)} ${sign(t.currency)}` : t.currency === unit ? '' : `${plain(t.quantity * t.price, 2)} ${sign(t.currency)}`
  // Her işlem kendi gününün kuruyla çevrilir; TL için kuru yazılmamışsa çizgi çıkar.
  const rate = factor(t, unit)
  const body = <>
    <span className={'badge' + (t.type === 'buy' ? ' badge-info' : t.type === 'sell' ? ' badge-warning' : '')} style={{ minWidth: 74, justifyContent: 'center' }}>{TYPE_NAMES[t.type]}</span>
    <span className="grow" style={{ textAlign: 'left' }}><strong>{asset?.ticker ?? account(t.accountId)}</strong>{t.type === 'transfer' && ` → ${account(t.toAccountId)}`}
      <span className="subtle" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>{dateName(t.date)}{asset && ` · ${account(t.accountId)}`}{t.usdTry !== null && ` · kur ${plain(t.usdTry, 4)}`}{t.note && ` · ${t.note}`}</span></span>
    <span className="num" style={{ textAlign: 'right' }}><Money value={rate === null ? null : t.quantity * t.price * rate} /><span className="subtle" data-entered style={{ display: 'block', fontSize: 'var(--text-xs)' }}>{detail}</span></span>
  </>
  if (!onOpen) return <div className="list-row">{body}</div>
  return <button className="list-row list-row-link" style={{ border: 0, background: 'none' }} onClick={onOpen}>{body}</button>
}
