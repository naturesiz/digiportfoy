import { useState } from 'react'
import { amount, signedAmount, useData } from '../app/data'
import { PieChart, StackChart } from '../components/diagrams'
import { Card, Money, Rate } from '../components/ui'
import { compact } from '../engine/numbers'
import { factor, type Position } from '../engine/positions'
import type { Transaction, TxType } from '../engine/types'

const WAYS = [['total', 'Toplam'], ['unrealised', 'Eldeki'], ['realised', 'Satıştan'], ['income', 'Temettü']] as const
/** Ürünler sonuçlarına göre sıralı; çubuk sıfırdan iki yana uzar. */
export function ResultsCard({ positions }: { positions: Position[] }) {
  const { unit } = useData(), [way, setWay] = useState<typeof WAYS[number][0]>('total'), [all, setAll] = useState(false)
  const list = positions.flatMap(p => { const v = p[way]; return v === null || Math.abs(v) < 0.5 ? [] : [{ id: p.asset.id, name: p.asset.ticker, value: v }] }).toSorted((a, b) => b.value - a.value)
  const low = Math.min(0, ...list.map(x => x.value)), span = Math.max(0, ...list.map(x => x.value)) - low || 1, at = (v: number) => (v - low) / span * 100
  const shown = all || list.length <= 12 ? list : [...list.slice(0, 6), ...list.slice(-6)]
  return <Card title="Kim kazandırdı, kim kaybettirdi?">
    <div className="controls spaced"><div className="segmented" role="group" aria-label="Sonucun türü">{WAYS.map(([k, name]) => <button key={k} type="button" aria-pressed={way === k} onClick={() => setWay(k)}>{name}</button>)}</div></div>
    {list.length ? <div className="steps">{shown.map(x => <div key={x.id} className="step"><span>{x.name}</span><span className="step-track"><i style={{ left: `${at(Math.min(0, x.value))}%`, width: `${Math.abs(x.value) / span * 100}%`, background: `var(--c-${x.value >= 0 ? 'success' : 'danger'})` }} /></span>
      <span className={'num ' + (x.value >= 0 ? 'up' : 'down')}>{signedAmount(x.value, unit)}</span></div>)}</div> : <p className="muted">Bu türde sonuç yok.</p>}
    {list.length > 12 && <button className="btn btn-sm btn-ghost" onClick={() => setAll(!all)}>{all ? 'Kısalt' : `Ortadaki ${list.length - 12} ürünü de göster`}</button>}
    <p className="field-hint">Toplam, eldeki kâr/zarar, satış sonucu ve temettünün toplamıdır.</p>
  </Card>
}

/** Eldeki ürünler sınıflarına göre toplanır. */
export function ClassesCard({ positions }: { positions: Position[] }) {
  const { unit } = useData(), groups = new Map<string, { value: number; cost: number; other: number }>()
  for (const p of positions) {
    const g = groups.get(p.asset.assetClass) ?? { value: 0, cost: 0, other: 0 }
    if (p.unrealised !== null && p.quantity > 0) { g.value += p.value!; g.cost += p.cost! }
    g.other += (p.realised ?? 0) + (p.income ?? 0); groups.set(p.asset.assetClass, g)
  }
  const list = [...groups].toSorted((a, b) => b[1].value - a[1].value), held = list.filter(([, g]) => g.value > 0)
  if (held.length < 2) return null
  return <Card title="Sınıflara göre"><div className="split">
    <PieChart label="Eldeki ürünlerin sınıflara dağılımı" slices={held.map(([name, g]) => ({ name, value: g.value }))} format={v => amount(v, unit)} total={amount(held.reduce((s, [, g]) => s + g.value, 0), unit)} />
    <div className="table-wrap"><table className="table"><thead><tr><th>Sınıf</th><th className="n">Eldeki kâr/zarar</th><th className="n">Satış ve temettü</th></tr></thead>
      <tbody>{list.map(([name, g]) => <tr key={name}><td><strong>{name}</strong></td><td className="n"><Money value={g.value - g.cost} signed /><small><Rate value={g.cost > 0 ? g.value / g.cost - 1 : null} /></small></td><td className="n"><Money value={g.other} signed /></td></tr>)}</tbody></table></div>
  </div></Card>
}

const KIND: Partial<Record<TxType, 0 | 1 | 2>> = { buy: 0, sell: 1, income: 2 }
/** Yıllara göre alış, satış ve temettü tutarları. */
export function TradesCard({ transactions }: { transactions: Transaction[] }) {
  const { unit } = useData(), years = new Map<string, [number, number, number]>()
  let unknown = 0
  for (const t of transactions) {
    const k = KIND[t.type]
    if (k === undefined) continue
    const f = factor(t, unit)
    if (f === null) { unknown++; continue }
    const y = years.get(t.date.slice(0, 4)) ?? [0, 0, 0]
    y[k] = y[k]! + t.quantity * t.price * f; years.set(t.date.slice(0, 4), y)
  }
  const list = [...years].sort(([a], [b]) => a.localeCompare(b)), text = (v: number) => amount(v, unit)
  if (!list.length) return null
  return <Card title="Yıllara göre alış, satış ve temettü">
    <StackChart label="Yıllara göre işlem tutarları" names={['Alış', 'Satış', 'Temettü']} groups={[0, 1, 2]} format={compact} height={180} columns={list.map(([year, v]) => ({ label: year, parts: v, tip: <><strong>{year}</strong>Alış {text(v[0])}<br />Satış {text(v[1])}<br />Temettü {text(v[2])}</> }))} />
    <div className="table-wrap"><table className="table"><thead><tr><th>Yıl</th><th className="n">Alış</th><th className="n">Satış</th><th className="n">Temettü</th></tr></thead>
      <tbody>{list.toReversed().map(([year, v]) => <tr key={year}><td><strong>{year}</strong></td>{v.map((x, i) => <td key={i} className="n">{text(x)}</td>)}</tr>)}</tbody></table></div>
    {unknown > 0 && <p className="field-hint">{unknown} işlemin o günkü kuru yazılmadığı için TL toplamına girmedi.</p>}
  </Card>
}
