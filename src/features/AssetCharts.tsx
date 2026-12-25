import { useState } from 'react'
import { amount, monthName, shortMonth, signedAmount, useData } from '../app/data'
import { PieChart, StackChart } from '../components/diagrams'
import { Card, Money, Rate } from '../components/ui'
import { compact, share } from '../engine/numbers'
import type { Position } from '../engine/positions'
import { bySpan } from '../engine/trades'
import { shiftMonth } from '../engine/months'
import type { Transaction } from '../engine/types'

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
export function ClassesCard({ positions, onSelect }: { positions: Position[]; onSelect: (id: string) => void }) {
  const { unit } = useData(), [chosen, setChosen] = useState<string | null>(null), groups = new Map<string, { value: number; cost: number; other: number }>()
  for (const p of positions) {
    const g = groups.get(p.asset.assetClass) ?? { value: 0, cost: 0, other: 0 }
    if (p.unrealised !== null && p.quantity > 0) { g.value += p.value!; g.cost += p.cost! }
    g.other += (p.realised ?? 0) + (p.income ?? 0); groups.set(p.asset.assetClass, g)
  }
  const list = [...groups].toSorted((a, b) => b[1].value - a[1].value), held = list.filter(([, g]) => g.value > 0)
  if (held.length < 2) return null
  const [picked, whole] = held.find(([name]) => name === chosen) ?? held[0]!
  const inside = positions.filter(p => p.asset.assetClass === picked && p.quantity > 0 && p.value !== null).toSorted((a, b) => b.value! - a.value!)
  return <Card title="Sınıflara göre"><div className="split">
    <PieChart label="Eldeki ürünlerin sınıflara dağılımı" slices={held.map(([name, g]) => ({ name, value: g.value }))} format={v => amount(v, unit)} total={amount(held.reduce((s, [, g]) => s + g.value, 0), unit)} picked={picked} onPick={setChosen} />
    <div className="table-wrap"><table className="table"><thead><tr><th>Sınıf</th><th className="n">Eldeki kâr/zarar</th><th className="n">Satış ve temettü</th></tr></thead>
      <tbody>{list.map(([name, g]) => <tr key={name}><td><strong>{name}</strong></td><td className="n"><Money value={g.value - g.cost} signed /><small><Rate value={g.cost > 0 ? g.value / g.cost - 1 : null} /></small></td><td className="n"><Money value={g.other} signed /></td></tr>)}</tbody></table></div>
  </div>
    <h3 className="section-title section-gap">{picked}, {inside.length} ürün</h3>
    <div className="list">{inside.map(p => <button className="list-row list-row-link" style={{ border: 0, background: 'none' }} key={p.asset.id} onClick={() => onSelect(p.asset.id)}><span className="grow" style={{ textAlign: 'left' }}><strong>{p.asset.ticker}</strong><span className="subtle small">sınıfın {share(p.value! / whole.value)} kadarı</span></span>
      <span className="num" style={{ textAlign: 'right' }}><strong>{amount(p.value!, unit)}</strong>{p.unrealised !== null && <span className="small"><Money value={p.unrealised} signed /> <Rate value={p.unrealisedRate} /></span>}</span></button>)}</div>
    <p className="field-hint">Halkadaki bir sınıfa dokununca o sınıfın ürünleri görünür.</p></Card>
}

/** Yıllara ya da aylara göre alış, satış ve temettü tutarları. */
export function TradesCard({ transactions }: { transactions: Transaction[] }) {
  const { unit, today } = useData(), [monthly, setMonthly] = useState(false)
  const { rows, unknown } = bySpan(transactions, unit, monthly ? 7 : 4), text = (v: number) => amount(v, unit)
  if (!rows.size) return null
  // Aylıkta işlemsiz aylar da yerinde durur; son iki yıl görünür.
  const list = monthly ? Array.from({ length: 24 }, (_, i) => shiftMonth(today.slice(0, 7), i - 23)).map(m => [m, rows.get(m) ?? [0, 0, 0]] as const) : [...rows].sort(([a], [b]) => a.localeCompare(b))
  const name = (key: string) => monthly ? monthName(key) : key
  return <Card title="Alış, satış ve temettü">
    <div className="controls spaced"><div className="segmented" role="group" aria-label="Tutarların dönemi"><button type="button" aria-pressed={!monthly} onClick={() => setMonthly(false)}>Yıl yıl</button><button type="button" aria-pressed={monthly} onClick={() => setMonthly(true)}>Ay ay</button></div></div>
    <StackChart label={`${monthly ? 'Aylara' : 'Yıllara'} göre işlem tutarları`} names={['Alış', 'Satış', 'Temettü']} groups={[0, 1, 2]} format={compact} height={180} columns={list.map(([key, v]) => ({ label: monthly ? shortMonth(key) : key, parts: [...v], tip: <><strong>{name(key)}</strong>Alış {text(v[0])}<br />Satış {text(v[1])}<br />Temettü {text(v[2])}</> }))} />
    <div className="table-wrap"><table className="table"><thead><tr><th>{monthly ? 'Ay' : 'Yıl'}</th><th className="n">Alış</th><th className="n">Satış</th><th className="n">Temettü</th></tr></thead>
      <tbody>{list.toReversed().filter(([, v]) => v.some(x => x > 0)).map(([key, v]) => <tr key={key}><td><strong>{name(key)}</strong></td>{v.map((x, i) => <td key={i} className="n">{text(x)}</td>)}</tr>)}</tbody></table></div>
    {unknown > 0 && <p className="field-hint">{unknown} işlemin o günkü kuru yazılmadığı için TL toplamına girmedi.</p>}
  </Card>
}
