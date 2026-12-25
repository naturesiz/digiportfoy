import { amount, dateName, monthName, useData } from '../app/data'
import { toast } from '../app/toast'
import { TimeChart } from '../components/charts'
import { Card, Field, Money, Rate } from '../components/ui'
import { useAction } from '../components/useAction'
import { saveAsset } from '../db/repo'
import { compact, plain } from '../engine/numbers'
import type { Position } from '../engine/positions'
import { SECTORS, sectorOf } from '../engine/sectors'
import { indexTwin, priceSteps } from '../engine/trades'
import type { Asset } from '../engine/types'
import { sp500At, sp500Last } from '../engine/world'

const TRADE = { buy: 'Alış', sell: 'Satış' } as const
/** Ürünün bilinen fiyatları: alım satımlar, ay kapanışları ve son yazılan. */
export function AssetHistory({ asset }: { asset: Asset }) {
  const { transactions, months, unit, lira, usdTry } = useData()
  const steps = priceSteps(asset, transactions, months, unit, m => lira?.end(m) ?? null, usdTry)
  if (steps.length < 2) return null
  const each = (v: number) => amount(v, unit, Math.abs(v) < 1 ? 4 : 2), first = steps[0]!, last = steps.at(-1)!
  return <section><h3 className="section-title">Fiyatın seyri</h3>
    <TimeChart kind="line" height={170} label={`${asset.ticker} fiyatı`} format={v => v < 100 ? plain(v, v < 1 ? 4 : 2) : compact(v)}
      points={steps.map(s => ({ label: dateName(s.date), value: s.price, tip: <><strong>{each(s.price)}</strong>{s.type && <>{TRADE[s.type]}<br /></>}{dateName(s.date)}</> }))} />
    <p className="field-hint">{dateName(first.date)} gününden {dateName(last.date)} gününe <Rate value={last.price / first.price - 1} />. Yalnız fiyatı yazılmış günler var: alım satımlar, ay kapanışları ve son fiyat. Aralıkları eşit değildir.</p></section>
}

export function SectorField({ asset }: { asset: Asset }) {
  const { busy, run } = useAction(), now = sectorOf(asset) ?? '', known: readonly string[] = SECTORS
  return <Field label="Sektör">{id => <select id={id} className="select" style={{ maxWidth: 260 }} disabled={busy} value={now}
    onChange={e => void run(async () => { await saveAsset({ ...asset, sector: e.target.value || undefined }); toast('Sektör yazıldı') })}>
    <option value="">Yazılmamış</option>{(now && !known.includes(now) ? [now, ...known] : known).map(s => <option key={s} value={s}>{s}</option>)}</select>}</Field>
}

/** Yalnız hisseler; fonda, altında ya da kriptoda duran para bu ölçüyle karşılaştırılmaz. */
const COMPARED = ['ABD hissesi', 'BIST']
/** Aynı para aynı günlerde S&P 500'e konsaydı. Dolarla ölçülür, tutar bugünkü kurla gösterilir. */
export function IndexCard({ positions }: { positions: Position[] }) {
  const { transactions, today, unit, usdTry } = useData(), rate = unit === 'USD' ? 1 : usdTry
  const rows = positions.flatMap(p => {
    if (!COMPARED.includes(p.asset.assetClass) || p.asset.price === null) return []
    const day = p.asset.priceDate ?? today, twin = indexTwin(transactions, p.asset.id, sp500At, day), value = p.quantity * p.asset.price / p.asset.priceFx
    return twin && twin.cost > 0 ? [{ id: p.asset.id, name: p.asset.ticker, cost: twin.cost, value, twin: twin.value }] : []
  }).toSorted((a, b) => b.value - b.twin - (a.value - a.twin))
  if (!rows.length || !rate) return null
  const sum = (k: 'cost' | 'value' | 'twin') => rows.reduce((s, r) => s + r[k], 0), gap = (sum('value') - sum('twin')) * rate
  const line = (r: { name: string; cost: number; value: number; twin: number }) => <><td className="head"><strong>{r.name}</strong></td><td className="n" data-label="Ürün, dolarla"><Rate value={r.value / r.cost - 1} /></td><td className="n" data-label="S&P 500"><Rate value={r.twin / r.cost - 1} /></td><td className="n" data-label="Fark"><Money value={(r.value - r.twin) * rate} signed /></td></>
  return <Card title="Hisselerin S&P 500’ü geçti mi?">
    <div className="table-wrap"><table className="table stack-rows"><thead><tr><th>Ürün</th><th className="n">Ürün, dolarla</th><th className="n">S&P 500</th><th className="n">Fark</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.id}>{line(r)}</tr>)}</tbody>{rows.length > 1 && <tfoot><tr>{line({ name: 'Toplam', cost: sum('cost'), value: sum('value'), twin: sum('twin') })}</tr></tfoot>}</table></div>
    <p className="field-hint">Eldeki hisselere koyduğun para aynı günlerde S&P 500’e konsaydı bugün {gap >= 0 ? `${amount(gap, unit)} eksik` : `${amount(-gap, unit)} fazla`} olurdu. Alıştan bugüne, dolar bazında; temettü iki tarafta da sayılmaz. Alış günleri bilinmeyen devir kayıtları girmez. Endeks {monthName(sp500Last)} sonuna kadar.</p>
  </Card>
}
