import { useState } from 'react'
import { dateName, useData } from '../app/data'
import { toast } from '../app/toast'
import { Card, Dialog, Empty, Field, Money, Notice, NumberInput, PageHeader, Rate, Stat, UnitToggle } from '../components/ui'
import { useAction } from '../components/useAction'
import { savePrices } from '../db/repo'
import { parseInput, plain, readPriceList } from '../engine/numbers'
import { computePositions, totals, type Position } from '../engine/positions'
import { LedgerRow } from './LedgerRow'

export default function AssetsScreen() {
  const { transactions, assets, unit, usdTry } = useData()
  const [pricing, setPricing] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const positions = computePositions(transactions, assets, unit, undefined, usdTry)
  const open = positions.filter(p => p.quantity > 0).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
  const closed = positions.filter(p => p.quantity === 0 && transactions.some(t => t.assetId === p.asset.id))
  const sum = totals(positions)
  const issues = positions.flatMap(p => p.issues.map(i => `${p.asset.ticker}, ${i}`))
  const chosen = positions.find(p => p.asset.id === selected)
  return <>
    <PageHeader title="Varlıklar" subtitle="Alıştan bugüne kâr ve zarar">
      <UnitToggle unit={unit} />
      <button className="btn btn-primary" disabled={!open.length} onClick={() => setPricing(true)}>Fiyatları güncelle</button>
    </PageHeader>
    {issues.length > 0 && <Notice kind="error"><strong>Elde olandan fazla satış var.</strong> Eksik bir alış olabilir.<ul>{issues.map(i => <li key={i}>{i}</li>)}</ul></Notice>}
    {sum.missing > 0 && <Notice>{sum.missing} ürünün {unit === 'TRY' ? 'güncel fiyatı ya da alış günü kuru' : 'güncel fiyatı'} yazılmamış. Bu ürünler toplamlara girmiyor.</Notice>}
    {open.length > 0 && <div className="grid grid-3">
      <Stat label="Güncel değer" hint={<>Maliyet <Money value={sum.cost} unit={unit} /></>}><Money value={sum.value} unit={unit} /></Stat>
      <Stat label="Eldeki ürünlerde kâr/zarar" hint={<Rate value={sum.unrealisedRate} />}><Money value={sum.unrealised} unit={unit} signed /></Stat>
      <Stat label="Toplam sonuç" hint={<>Satışlardan <Money value={sum.realised} unit={unit} signed />, temettü <Money value={sum.income} unit={unit} /></>}><Money value={sum.unrealised + sum.realised + sum.income} unit={unit} signed /></Stat>
    </div>}
    <Card title="Eldeki ürünler">
      {open.length ? <Table positions={open} unit={unit} onSelect={setSelected} /> : <Empty title="Elde ürün yok">İlk alışını İşlemler ekranından yazabilirsin.</Empty>}
    </Card>
    {closed.length > 0 && <Card title="Tamamı satılanlar"><Table positions={closed} unit={unit} onSelect={setSelected} closed /></Card>}
    {pricing && <PriceDialog positions={open} onClose={() => setPricing(false)} />}
    {chosen && <AssetDialog position={chosen} onClose={() => setSelected(null)} />}
  </>
}

function Table({ positions, unit, closed, onSelect }: { positions: Position[]; unit: 'USD' | 'TRY'; closed?: boolean; onSelect: (id: string) => void }) {
  return <div className="table-wrap"><table className="table">
    <thead><tr><th>Ürün</th>{!closed && <><th className="n">Adet</th><th className="n">Birim maliyet</th><th className="n">Değer</th><th className="n">Kâr/zarar</th></>}<th className="n">Satıştan</th><th className="n">Temettü</th><th className="n">Toplam</th></tr></thead>
    <tbody>{positions.map(p => <tr key={p.asset.id}>
      <td><button className="cell-link" onClick={() => onSelect(p.asset.id)}>{p.asset.ticker}<small>{p.asset.name}</small></button></td>
      {!closed && <>
        <td className="n">{plain(p.quantity, 4)}</td>
        <td className="n">{p.average === null ? '–' : `${plain(p.average, 2)} ${unit === 'TRY' ? '₺' : '$'}`}</td>
        <td className="n"><Money value={p.value} unit={unit} /></td>
        <td className="n"><Money value={p.unrealised} unit={unit} signed /><small><Rate value={p.unrealisedRate} /></small></td>
      </>}
      <td className="n"><Money value={p.realised} unit={unit} signed /></td><td className="n"><Money value={p.income} unit={unit} /></td><td className="n"><strong><Money value={p.total} unit={unit} signed /></strong></td>
    </tr>)}</tbody>
  </table></div>
}

function AssetDialog({ position: p, onClose }: { position: Position; onClose: () => void }) {
  const { transactions, assets, usdTry } = useData()
  const both = (['USD', 'TRY'] as const).map(unit => ({ unit, p: computePositions(transactions, assets, unit, undefined, usdTry).find(x => x.asset.id === p.asset.id)! }))
  const list = transactions.filter(t => t.assetId === p.asset.id).sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq)
  return <Dialog title={`${p.asset.ticker} · ${p.asset.name}`} wide onClose={onClose}>
    <p className="muted">{p.asset.assetClass}. {p.asset.price === null ? 'Güncel fiyat yazılmamış.' : `Son fiyat ${plain(p.asset.price, 4)} ${p.asset.currency}${p.asset.priceDate ? ', ' + dateName(p.asset.priceDate) : ''}.`}</p>
    <div className="table-wrap"><table className="table">
      <thead><tr><th>Alıştan bugüne</th><th className="n">Maliyet</th><th className="n">Değer</th><th className="n">Eldekinde</th><th className="n">Satıştan</th><th className="n">Temettü</th><th className="n">Toplam</th></tr></thead>
      <tbody>{both.map(({ unit, p }) => <tr key={unit}><td>{unit === 'USD' ? 'Dolar' : 'TL'}</td><td className="n"><Money value={p.cost} unit={unit} /></td><td className="n"><Money value={p.value} unit={unit} /></td>
        <td className="n"><Money value={p.unrealised} unit={unit} signed /><small><Rate value={p.unrealisedRate} /></small></td><td className="n"><Money value={p.realised} unit={unit} signed /></td>
        <td className="n"><Money value={p.income} unit={unit} /></td><td className="n"><strong><Money value={p.total} unit={unit} signed /></strong></td></tr>)}</tbody>
    </table></div>
    <div className="list">{list.map(t => <LedgerRow key={t.id} t={t} />)}</div>
  </Dialog>
}

function PriceDialog({ positions, onClose }: { positions: Position[]; onClose: () => void }) {
  const { usdTry, today } = useData()
  const [rate, setRate] = useState(usdTry ? plain(usdTry) : '')
  const [values, setValues] = useState<Record<string, { price: string; fx: string }>>(() => Object.fromEntries(positions.map(({ asset: a }) =>
    [a.id, { price: a.price === null ? '' : plain(a.price, 8), fx: a.currency === 'USD' || a.currency === 'TRY' ? '' : plain(a.priceFx) }])))
  const [pasted, setPasted] = useState<number | null>(null)
  const { error, busy, run } = useAction()
  const paste = (text: string) => {
    const list = readPriceList(text), found = positions.filter(p => list.has(p.asset.ticker.toLocaleUpperCase('en-US')))
    setPasted(text.trim() ? found.length : null)
    setValues(v => ({ ...v, ...Object.fromEntries(found.map(({ asset: a }) => [a.id, { ...v[a.id]!, price: plain(list.get(a.ticker.toLocaleUpperCase('en-US'))!, 8) }])) }))
  }
  /** Son fiyatın üç katından uzak fiyat çoğunlukla yanlış para birimi ya da kaymış ondalıktır. */
  const odd = positions.filter(({ asset: a }) => { const n = parseInput(values[a.id]!.price); return n !== null && n > 0 && !!a.price && (n / a.price > 3 || a.price / n > 3) })
  const save = () => run(async () => {
    const lira = rate.trim() ? parseInput(rate) : null
    if (rate.trim() && !(lira && lira > 0)) throw new Error('USD/TL kuru okunamadı.')
    const changed = positions.flatMap(({ asset: a }) => {
      const v = values[a.id]!
      if (!v.price.trim()) return []
      const price = parseInput(v.price)
      const fx = a.currency === 'USD' ? 1 : a.currency === 'TRY' ? lira : parseInput(v.fx)
      if (price === null || price < 0) throw new Error(`${a.ticker}: fiyat okunamadı.`)
      if (!fx || fx <= 0) throw new Error(`${a.ticker}: kur gerekli.`)
      return [{ ...a, price, priceFx: fx, priceDate: today, updatedAt: Date.now() }]
    })
    await savePrices(changed, lira)
    toast('Fiyatlar güncellendi'); onClose()
  })
  return <Dialog title="Güncel fiyatlar" onClose={onClose}>
    <Field label="Bugünkü USD/TL">{id => <NumberInput id={id} value={rate} onChange={setRate} />}</Field>
    <Field label="Fiyat listesi yapıştır" hint={pasted === null ? 'Numbers’ta kod ve fiyat sütunlarını kopyala; her ürün kendi para biriminde olmalı' : `${pasted} ürünün fiyatı dolduruldu, kaydetmeden önce kontrol et`}>{id => <textarea id={id} className="input" rows={2} onChange={e => paste(e.target.value)} />}</Field>
    {positions.map(({ asset: a }) => <div className="row" key={a.id}>
      <span className="grow"><strong>{a.ticker}</strong> <span className="subtle">{a.name}</span></span>
      {values[a.id]!.fx !== '' && <div style={{ width: 120 }}><NumberInput aria-label={`${a.ticker}, 1 USD kaç ${a.currency}`} value={values[a.id]!.fx} onChange={fx => setValues(v => ({ ...v, [a.id]: { ...v[a.id]!, fx } }))} /></div>}
      <div style={{ width: 150 }}><NumberInput aria-label={`${a.ticker} fiyatı`} value={values[a.id]!.price} onChange={price => setValues(v => ({ ...v, [a.id]: { ...v[a.id]!, price } }))} /></div>
      <span className="subtle" style={{ width: 34 }}>{a.currency}</span>
    </div>)}
    {odd.length > 0 && <Notice>{odd.map(p => p.asset.ticker).join(', ')}: yeni fiyat öncekinden çok farklı. Para birimini ve virgülü kontrol et.</Notice>}
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" disabled={busy} onClick={save}>Kaydet</button></div>
  </Dialog>
}
