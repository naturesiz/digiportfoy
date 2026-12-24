import { useState } from 'react'
import { monthName, useData } from '../app/data'
import { Card, Field, Money, NumberInput } from '../components/ui'
import { setMeta } from '../db/repo'
import type { MonthResult } from '../engine/months'
import { checkNumbers, type NumbersTotals } from '../engine/numbersCheck'
import { checkKey, readTotals, savedTotals, type TypedTotals } from './numbersTotals'

const LABELS: Record<keyof NumbersTotals, string> = { close: 'Ay sonu toplamı', saving: 'Net birikim', result: 'Aylık getiri' }
const CAUSES = {
  close: 'Hesapların ay sonu değerlerini Numbers’taki sütunla tek tek karşılaştır.',
  flow: 'Ay sonu tutuyor; bir hesapta katkı ya da çekim iki yerde farklı yazılmış.',
  opening: 'Ay sonu ve birikim tutuyor; önceki ayın kapanışı iki yerde farklı.',
}

/** İki düzen birlikte kullanılırken Numbers'ın o ay yazdığı toplamlarla denetim. Yalnız bu cihazda durur, kapanışı değiştirmez. */
export function NumbersCheckCard({ month, result }: { month: string; result: MonthResult }) {
  const { meta } = useData()
  const [typed, setTyped] = useState(() => savedTotals(meta, month))
  const check = checkNumbers(result, readTotals(typed))
  const write = (patch: Partial<TypedTotals>) => { const next = { ...typed, ...patch }; setTyped(next); void setMeta(checkKey(month), next) }
  return <Card title="Numbers ile karşılaştır, dolar">
    <p className="muted">{monthName(month)} için Numbers’taki toplamları yaz; uygulamanın bulduğuyla yan yana gelsin. Kapanışı değiştirmez.</p>
    <div className="form-grid" style={{ marginTop: 'var(--space-4)' }}>{(Object.keys(LABELS) as Array<keyof NumbersTotals>).map(key => {
      const item = check.items.find(i => i.key === key)
      return <Field key={key} label={'Numbers: ' + LABELS[key]} hint={item && (item.ok ? 'Tutuyor' : <>Uygulamada <Money value={item.ours} unit="USD" />, fark <Money value={item.difference} unit="USD" signed /></>)}>{id => <NumberInput id={id} signed value={typed[key]} onChange={v => write({ [key]: v })} />}</Field>
    })}</div>
    {check.ok !== null && <p role="status"><strong>{check.ok ? 'Yazdığın toplamlar tutuyor.' : 'Fark var.'}</strong>{check.cause && ' ' + CAUSES[check.cause]}</p>}
  </Card>
}
