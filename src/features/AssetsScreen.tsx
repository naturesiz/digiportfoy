import { useState } from 'react'
import { amount, dateName, monthName, useData } from '../app/data'
import { useRates } from '../app/rates'
import { toast } from '../app/toast'
import { PriceList } from '../components/PriceList'
import { Card, Dialog, Empty, Field, Money, Notice, NumberInput, PageHeader, Rate, Stat } from '../components/ui'
import { useAction } from '../components/useAction'
import { savePrices } from '../db/repo'
import { rateOn } from '../engine/market'
import { lastChange, type PriceChange } from '../engine/prices'
import { parseInput, percent, plain, share, sign } from '../engine/numbers'
import { accountValues, computePositions, totals, type Position } from '../engine/positions'
import { bitcoin } from '../engine/world'
import { ClassesCard, ResultsCard } from './AssetCharts'
import { AssetHistory, IndexCard, SectorField } from './AssetDetails'
import { LedgerRow } from './LedgerRow'
import { SectorsCard } from './SectorsCard'

const daysBefore = (day: string, n: number) => new Date(Date.parse(day) - n * 864e5).toISOString().slice(0, 10)

export default function AssetsScreen() {
  const { transactions, assets, unit, usdTry, today } = useData()
  const [pricing, setPricing] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const positions = computePositions(transactions, assets, unit, undefined, usdTry)
  const open = positions.filter(p => p.quantity > 0).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
  const closed = positions.filter(p => p.quantity === 0 && transactions.some(t => t.assetId === p.asset.id))
  const sum = totals(positions)
  const issues = positions.flatMap(p => p.issues.map(i => `${p.asset.ticker}, ${i}`))
  const limit = daysBefore(today, 35)
  const old = open.flatMap(p => p.asset.price !== null && p.asset.priceDate && p.asset.priceDate < limit ? [p.asset.priceDate] : []).sort()
  const chosen = positions.find(p => p.asset.id === selected)
  return <>
    <PageHeader title="Varlıklar" subtitle="Alıştan bugüne kâr ve zarar">
      <button className="btn btn-primary" disabled={!open.length} onClick={() => setPricing(true)}>Fiyatları güncelle</button>
    </PageHeader>
    {issues.length > 0 && <Notice kind="error"><strong>Elde olandan fazla satış var.</strong> Eksik bir alış olabilir.<ul>{issues.map(i => <li key={i}>{i}</li>)}</ul></Notice>}
    {sum.missing > 0 && <Notice>{sum.missing} ürünün {unit === 'TRY' ? 'güncel fiyatı ya da alış günü kuru' : 'güncel fiyatı'} yazılmamış. Bu ürünler toplamlara girmiyor.</Notice>}
    {old.length > 0 && <Notice>{old.length} ürünün fiyatı bir aydan eski, en eskisi {dateName(old[0]!)}. Değerler bu fiyatlarla hesaplanır, ay kapanışındaki toplamla tutmayabilir.</Notice>}
    {open.length > 0 && <div className="grid grid-3">
      <Stat label="Güncel değer" hint={<>Maliyet <Money value={sum.cost} /></>}><Money value={sum.value} /></Stat>
      <Stat label="Eldeki ürünlerde kâr/zarar" hint={<Rate value={sum.unrealisedRate} />}><Money value={sum.unrealised} signed /></Stat>
      <Stat label="Toplam sonuç" hint={<>Satışlardan <Money value={sum.realised} signed />, temettü <Money value={sum.income} /></>}><Money value={sum.unrealised + sum.realised + sum.income} signed /></Stat>
    </div>}
    <Card title="Eldeki ürünler">
      {open.length ? <Table positions={open} limit={limit} onSelect={setSelected} /> : <Empty title="Elde ürün yok">İlk alışını İşlemler ekranından yazabilirsin.</Empty>}
    </Card>
    {positions.length > 1 && <><ClassesCard positions={positions} onSelect={setSelected} /><SectorsCard positions={open} onSelect={setSelected} /><IndexCard positions={open} /><ResultsCard positions={positions} /></>}
    {closed.length > 0 && <Card title="Tamamı satılanlar"><Table positions={closed} onSelect={setSelected} closed /></Card>}
    <Reconcile />
    {pricing && <PriceDialog positions={open} onClose={() => setPricing(false)} />}
    {chosen && <AssetDialog position={chosen} onClose={() => setSelected(null)} />}
  </>
}

function Table({ positions, closed, limit = '', onSelect }: { positions: Position[]; closed?: boolean; limit?: string; onSelect: (id: string) => void }) {
  const { unit, months } = useData(), whole = positions.reduce((s, p) => s + (p.value ?? 0), 0)
  const each = (v: number) => amount(v, unit, Math.abs(v) < 1 ? 4 : 2)
  // Telefonda ürünün değeri ve kârı kaydırmadan görünür; kalanı ürüne dokununca açılır.
  const rest = closed ? 'n' : 'n wide'
  // Hiçbir üründe karşılığı olmayan sütun yer kaplamasın.
  const moved = !closed && positions.some(p => lastChange(p.asset, months)), paid = positions.some(p => p.income !== 0), sold = closed || positions.some(p => p.realised !== 0)
  return <div className="table-wrap"><table className="table">
    <thead><tr><th>Ürün</th>{!closed && <><th className="n wide">Adet</th><th className="n wide">Maliyet</th><th className="n">Değer</th><th className="n wide">Pay</th>{moved && <th className="n wide">Son değişim</th>}<th className="n">Kâr/zarar</th></>}{sold && <th className={rest}>Satıştan</th>}{paid && <th className={rest}>Temettü</th>}{(sold || paid) && <th className={rest}>Toplam</th>}</tr></thead>
    <tbody>{positions.map(p => <tr key={p.asset.id}>
      <td><button className="cell-link" onClick={() => onSelect(p.asset.id)}>{p.asset.ticker}<small>{p.asset.name}</small>{!closed && <small className="narrow">{plain(p.quantity, 4)} adet</small>}{!closed && <small className="narrow">maliyet <Money value={p.cost} /></small>}</button></td>
      {!closed && <>
        <td className="n wide">{plain(p.quantity, 4)}</td>
        <td className="n wide"><Money value={p.cost} />{p.average !== null && <small>birim {each(p.average)}</small>}</td>
        <td className="n"><Money value={p.value} />{p.value !== null && <small>fiyat {each(p.value / p.quantity)}</small>}{p.value !== null && whole > 0 && <small className="narrow">payı {share(p.value / whole)}</small>}{p.asset.priceDate && p.asset.priceDate < limit && <small>{dateName(p.asset.priceDate)}</small>}</td>
        <td className="n wide">{p.value !== null && whole > 0 ? share(p.value / whole) : '–'}</td>
        {moved && <td className="n wide"><Change change={lastChange(p.asset, months)} value={p.value} /></td>}
        <td className="n"><Money value={p.unrealised} signed /><small><Rate value={p.unrealisedRate} /></small></td>
      </>}
      {sold && <td className={rest}>{p.realised === 0 ? '–' : <Money value={p.realised} signed />}</td>}{paid && <td className={rest}>{p.income === 0 ? '–' : <Money value={p.income} />}</td>}{(sold || paid) && <td className={rest}><strong><Money value={p.total} signed /></strong></td>}
    </tr>)}</tbody>
  </table></div>
}

/** Son yazılan fiyatın bir öncekine göre değişimi ve bugünkü değere etkisi. */
function Change({ change, value }: { change: PriceChange | null; value: number | null }) {
  if (!change) return <>–</>
  return <><Rate value={change.rate} /><small>{value !== null && <><Money value={value - value / (1 + change.rate)} signed />, </>}{dateName(change.since)} fiyatına göre</small></>
}

/** Aynı hesabın iki kaynaktan gelen değeri: elle yazılan ay kapanışı ve işlemlerden çıkan ürün toplamı. */
function Reconcile() {
  const { accounts, assets, transactions, view, unit, usdTry } = useData()
  const last = view.at(-1), values = accountValues(transactions, assets, undefined, unit, usdTry)
  const rows = accounts.flatMap(a => values.has(a.id) ? [{ a, close: last?.rows.find(r => r.accountId === a.id)?.close ?? null, value: values.get(a.id)! }] : [])
  if (!last || !rows.some(r => r.close !== null)) return null
  const sum = (pick: (r: typeof rows[number]) => number | null) => rows.every(r => pick(r) !== null) ? rows.reduce((s, r) => s + pick(r)!, 0) : null
  const gap = (r: typeof rows[number]) => r.close === null || r.value === null ? null : r.value - r.close
  return <Card title="Ay kapanışıyla karşılaştırma">
    <div className="table-wrap"><table className="table stack-rows">
      <thead><tr><th>Hesap</th><th className="n">{monthName(last.month)}</th><th className="n">Ürünlerden</th><th className="n">Fark</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.a.id}><td className="head"><strong>{r.a.name}</strong></td><td className="n" data-label={monthName(last.month)}><Money value={r.close} /></td><td className="n" data-label="Ürünlerden"><Money value={r.value} /></td><td className="n" data-label="Fark"><Money value={gap(r)} signed /></td></tr>)}</tbody>
      <tfoot><tr><td className="head">Toplam</td><td className="n" data-label={monthName(last.month)}><Money value={sum(r => r.close)} /></td><td className="n" data-label="Ürünlerden"><Money value={sum(r => r.value)} /></td><td className="n" data-label="Fark"><Money value={sum(gap)} signed /></td></tr></tfoot>
    </table></div>
    <p className="field-hint">Bugün ekranındaki toplam ay kapanışından gelir, bu ekrandaki ise işlemlerden ve son fiyatlardan. Fark; eski bir fiyattan, hesaptaki nakitten, yazılmamış bir işlemden ya da kapanıştan sonraki alım satımdan doğar.</p>
  </Card>
}

function AssetDialog({ position: p, onClose }: { position: Position; onClose: () => void }) {
  const { transactions, assets, months, usdTry } = useData(), change = lastChange(p.asset, months)
  const both = (['USD', 'TRY'] as const).map(unit => ({ unit, p: computePositions(transactions, assets, unit, undefined, usdTry).find(x => x.asset.id === p.asset.id)! }))
  const list = transactions.filter(t => t.assetId === p.asset.id).sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq)
  return <Dialog title={`${p.asset.ticker} · ${p.asset.name}`} wide onClose={onClose}>
    <p className="muted">{p.asset.assetClass}. {p.asset.price === null ? 'Güncel fiyat yazılmamış.' : `Son fiyat ${plain(p.asset.price, 4)} ${sign(p.asset.currency)}${p.asset.priceDate ? ', ' + dateName(p.asset.priceDate) : ''}.`}{change && ` ${dateName(change.since)} fiyatına göre ${percent(change.rate)}.`}</p>
    <div className="table-wrap"><table className="table">
      <thead><tr><th>Alıştan bugüne</th><th className="n">Maliyet</th><th className="n">Değer</th><th className="n">Eldekinde</th><th className="n">Satıştan</th><th className="n">Temettü</th><th className="n">Toplam</th></tr></thead>
      <tbody>{both.map(({ unit, p }) => <tr key={unit}><td>{unit === 'USD' ? 'Dolar' : 'TL'}</td><td className="n"><Money value={p.cost} unit={unit} /></td><td className="n"><Money value={p.value} unit={unit} /></td>
        <td className="n"><Money value={p.unrealised} unit={unit} signed /><small><Rate value={p.unrealisedRate} /></small></td><td className="n"><Money value={p.realised} unit={unit} signed /></td>
        <td className="n"><Money value={p.income} unit={unit} /></td><td className="n"><strong><Money value={p.total} unit={unit} signed /></strong></td></tr>)}</tbody>
    </table></div>
    <AssetHistory asset={p.asset} />
    <SectorField asset={p.asset} />
    <div className="list">{list.map(t => <LedgerRow key={t.id} t={t} />)}</div>
  </Dialog>
}

function PriceDialog({ positions, onClose }: { positions: Position[]; onClose: () => void }) {
  const { usdTry, today } = useData()
  const official = rateOn(useRates(), today)
  const [typed, setRate] = useState<string | null>(null)
  const rate = typed ?? (official ? plain(official.rate) : usdTry ? plain(usdTry) : '')
  const [values, setValues] = useState<Record<string, { price: string; fx: string }>>(() => Object.fromEntries(positions.map(({ asset: a }) =>
    [a.id, { price: a.price === null ? '' : plain(a.price, 8), fx: a.currency === 'USD' || a.currency === 'TRY' ? '' : plain(a.priceFx) }])))
  const { error, busy, run } = useAction()
  /** Son fiyatın üç katından uzak fiyat çoğunlukla yanlış para birimi ya da kaymış ondalıktır. */
  const odd = positions.filter(({ asset: a }) => { const n = parseInput(values[a.id]!.price); return n !== null && n > 0 && !!a.price && (n / a.price > 3 || a.price / n > 3) })
  const coins = positions.filter(({ asset: a }) => a.currency === 'USD' && /^(BTC|BITCOIN)([-/ ]?USD)?$/i.test(a.ticker))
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
    <Field label="Bugünkü USD/TL" hint={official && `TCMB satış, ${dateName(official.date)}: ${plain(official.rate, 4)}`}>{id => <NumberInput id={id} value={rate} onChange={setRate} />}</Field>
    <PriceList assets={positions.map(p => p.asset)} onPrices={prices => setValues(v => ({ ...v, ...Object.fromEntries([...prices].map(([id, price]) => [id, { ...v[id]!, price }])) }))} />
    {positions.map(({ asset: a }) => <div className="row" key={a.id}>
      <span className="grow"><strong>{a.ticker}</strong> <span className="subtle">{a.name}</span></span>
      {values[a.id]!.fx !== '' && <div style={{ width: 120 }}><NumberInput aria-label={`${a.ticker}, 1 USD kaç ${a.currency}`} value={values[a.id]!.fx} onChange={fx => setValues(v => ({ ...v, [a.id]: { ...v[a.id]!, fx } }))} /></div>}
      <div style={{ width: 150 }}><NumberInput aria-label={`${a.ticker} fiyatı`} value={values[a.id]!.price} onChange={price => setValues(v => ({ ...v, [a.id]: { ...v[a.id]!, price } }))} /></div>
      <span className="subtle" style={{ width: 34 }}>{a.currency}</span>
    </div>)}
    {coins.map(({ asset: a }) => <p className="field-hint" key={a.id}>{a.ticker}: {dateName(bitcoin.date)} kapanışı {plain(bitcoin.usd, 0)} dolar. <button type="button" className="btn btn-sm btn-ghost" onClick={() => setValues(v => ({ ...v, [a.id]: { ...v[a.id]!, price: plain(bitcoin.usd) } }))}>Bunu yaz</button></p>)}
    {odd.length > 0 && <Notice>{odd.map(p => p.asset.ticker).join(', ')}: yeni fiyat öncekinden çok farklı. Para birimini ve virgülü kontrol et.</Notice>}
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" disabled={busy} onClick={save}>Kaydet</button></div>
  </Dialog>
}
