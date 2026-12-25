import { amount, useData } from '../app/data'
import { PieChart } from '../components/diagrams'
import { Card, Money, Rate } from '../components/ui'
import type { Position } from '../engine/positions'
import { sectorOf } from '../engine/sectors'

/** Eldeki ürünlerin iş kollarına dağılımı. Sektörü yazılmamış hisse ayrı durur, dokununca yazılır. */
export function SectorsCard({ positions, onSelect }: { positions: Position[]; onSelect: (id: string) => void }) {
  const { unit } = useData(), groups = new Map<string, { value: number; cost: number }>(), blank: Position[] = []
  for (const p of positions) {
    if (p.value === null || p.quantity <= 0) continue
    const name = sectorOf(p.asset)
    if (!name) blank.push(p)
    const g = groups.get(name ?? 'Yazılmamış') ?? { value: 0, cost: 0 }
    g.value += p.value; g.cost += p.cost ?? NaN; groups.set(name ?? 'Yazılmamış', g)
  }
  const list = [...groups].toSorted((a, b) => b[1].value - a[1].value), total = list.reduce((s, [, g]) => s + g.value, 0)
  if (!list.length) return null
  return <Card title="Sektörlere göre">
    <div className="split">
      <PieChart label="Eldeki ürünlerin sektörlere dağılımı" slices={list.map(([name, g]) => ({ name, value: g.value }))} format={v => amount(v, unit)} total={amount(total, unit)} />
      <div className="table-wrap"><table className="table"><thead><tr><th>Sektör</th><th className="n">Değer</th><th className="n">Kâr/zarar</th></tr></thead>
        <tbody>{list.map(([name, g]) => { const gain = Number.isNaN(g.cost) ? null : g.value - g.cost; return <tr key={name}><td><strong>{name}</strong></td><td className="n"><Money value={g.value} /></td><td className="n"><Money value={gain} signed /><small><Rate value={gain === null || g.cost <= 0 ? null : gain / g.cost} /></small></td></tr> })}</tbody></table></div>
    </div>
    {blank.length > 0 && <div className="controls" role="group" aria-label="Sektörü yazılmamış ürünler"><span className="field-hint">Sektörünü yaz:</span>{blank.map(p => <button key={p.asset.id} type="button" className="chip" onClick={() => onSelect(p.asset.id)}>{p.asset.ticker}</button>)}</div>}
  </Card>
}
