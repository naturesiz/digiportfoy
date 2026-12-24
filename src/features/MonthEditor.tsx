import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { monthName, useData } from '../app/data'
import { toast } from '../app/toast'
import { Card, Confirm, Empty, Field, Money, Notice, NumberInput, PageHeader, Rate, UnitToggle } from '../components/ui'
import { useAction } from '../components/useAction'
import { db } from '../db/db'
import { deleteMonth, saveMonth, setMeta } from '../db/repo'
import { assetMonths, type AssetMonth } from '../engine/assetMonths'
import { computeMonths, flowsFor, propertyIds, shiftMonth } from '../engine/months'
import { parseInput, plain } from '../engine/numbers'
import { computePositions } from '../engine/positions'
import { monthKey, type Month } from '../engine/types'

interface RowForm { open: string; contribution: string; withdrawal: string; transfer: string; close: string }
interface Form { usdTry: string; salary: string; expenses: string; note: string; rows: Record<string, RowForm>; prices: Record<string, { price: string; fx: string }> }

export default function MonthEditor() {
  const { month = '' } = useParams()
  const { today } = useData()
  if (!monthKey.safeParse(month).success || month > today.slice(0, 7)) return <Navigate to="/kapanis" replace />
  return <Editor key={month} month={month} />
}

const show = (n: number | null | undefined) => n ? plain(n, 8) : ''
const lastDay = (month: string) => new Date(Date.parse(shiftMonth(month, 1) + '-01T12:00:00Z') - 864e5).toISOString().slice(0, 10)

function Editor({ month }: { month: string }) {
  const data = useData()
  const { accounts, assets, transactions, months, results, unit, meta, today } = data
  const navigate = useNavigate()
  const saved = months.find(m => m.month === month)
  const earlier = results.filter(r => r.month < month)
  const previous = earlier.at(-1)
  const opening = (id: string) => previous?.rows.find(r => r.accountId === id)?.close ?? 0
  const held = computePositions(transactions.filter(t => t.date.slice(0, 7) <= month), assets).filter(p => p.quantity > 0)
  const draft = meta.get('draft:' + month) as Form | undefined

  const fresh = (): Form => {
    const flows = saved ? null : flowsFor(month, transactions)
    return {
      usdTry: show(saved?.usdTry), salary: show(saved?.salary), expenses: show(saved?.expenses), note: saved?.note ?? '',
      rows: Object.fromEntries(accounts.map(a => {
        const r = saved?.rows.find(x => x.accountId === a.id), f = flows?.get(a.id)
        return [a.id, {
          open: show(r?.open), contribution: show(r?.contribution ?? f?.contribution), withdrawal: show(r?.withdrawal ?? f?.withdrawal),
          transfer: show(r?.transfer ?? f?.transfer), close: r ? plain(r.close, 8) : '',
        }]
      })),
      prices: Object.fromEntries(assets.map(a => {
        const p = saved?.prices.find(x => x.assetId === a.id)
        return [a.id, { price: p ? plain(p.price, 8) : '', fx: p && a.currency !== 'USD' && a.currency !== 'TRY' ? plain(p.fx, 8) : '' }]
      })),
    }
  }
  const [form, setForm] = useState<Form>(() => {
    const base = fresh()
    // Taslaktan sonra eklenen hesap ve ürünler boş satırla gelsin.
    return draft ? { ...base, ...draft, rows: { ...base.rows, ...draft.rows }, prices: { ...base.prices, ...draft.prices } } : base
  })
  const [dirty, setDirty] = useState(!!draft)
  const [deleting, setDeleting] = useState(false)
  const { error, busy, run } = useAction()
  const done = useRef(false)

  // iPad uygulamayı arka planda kapatabilir; yazılanlar taslak olarak saklanır.
  useEffect(() => {
    if (!dirty) return
    const timer = setTimeout(() => { if (!done.current) void setMeta('draft:' + month, form) }, 300)
    return () => clearTimeout(timer)
  }, [form, dirty, month])

  const edit = (patch: Partial<Form>) => { setDirty(true); setForm(f => ({ ...f, ...patch })) }
  const editRow = (id: string, patch: Partial<RowForm>) => edit({ rows: { ...form.rows, [id]: { ...form.rows[id]!, ...patch } } })
  const editPrice = (id: string, patch: Partial<{ price: string; fx: string }>) => edit({ prices: { ...form.prices, [id]: { ...form.prices[id]!, ...patch } } })

  /** strict: kaydederken hata fırlatır; önizlemede okunamayan alan boş sayılır. */
  const build = (strict: boolean): Month => {
    const read = (raw: string, name: string, signed = false) => {
      if (!raw.trim()) return null
      const n = parseInput(raw)
      if (n !== null && (signed || n >= 0)) return n
      if (strict) throw new Error(`${name} okunamadı.`)
      return null
    }
    const usdTry = read(form.usdTry, 'USD/TL kuru')
    const rows = accounts.flatMap(a => {
      const f = form.rows[a.id]!
      const close = read(f.close, `${a.name}, ay sonu değeri`, true)
      const open = previous ? null : read(f.open, `${a.name}, açılış`, true)
      const row = {
        accountId: a.id, open, contribution: read(f.contribution, `${a.name}, katkı`) ?? 0,
        withdrawal: read(f.withdrawal, `${a.name}, çekim`) ?? 0, transfer: read(f.transfer, `${a.name}, transfer`, true) ?? 0,
      }
      if (close !== null) return [{ ...row, close }]
      if (strict && (opening(a.id) || open || row.contribution || row.withdrawal || row.transfer)) throw new Error(`${a.name} için ay sonu değerini yaz. Hesap boşaldıysa 0 yaz.`)
      return []
    })
    if (strict && !rows.length) throw new Error('En az bir hesabın ay sonu değerini yaz.')
    const prices = held.flatMap(({ asset: a }) => {
      const f = form.prices[a.id]!
      const price = read(f.price, `${a.ticker} fiyatı`)
      if (price === null) return []
      const fx = a.currency === 'USD' ? 1 : a.currency === 'TRY' ? usdTry : read(f.fx, `${a.ticker} kuru`)
      if (!fx) {
        if (strict) throw new Error(a.currency === 'TRY' ? `${a.ticker} TL fiyatlı; ay sonu USD/TL kurunu yaz.` : `${a.ticker}: 1 USD kaç ${a.currency}, yaz.`)
        return []
      }
      return [{ assetId: a.id, price, fx }]
    })
    return {
      month, usdTry: usdTry || null, rows, prices, salary: read(form.salary, 'Maaş'), expenses: read(form.expenses, 'Gider'),
      statedReturn: saved?.statedReturn ?? null, note: form.note.trim(), updatedAt: 0,
    }
  }

  const preview = build(false)
  const result = computeMonths([...months.filter(m => m.month < month), preview], propertyIds(accounts)).at(-1)!
  // Yazılmamış hesap önizlemede boş görünür; önceki değeri taşınmış sayılmaz.
  const written = new Set(preview.rows.map(r => r.accountId))
  const missing = accounts.filter(a => !written.has(a.id) && opening(a.id))
  const transferTotal = preview.rows.reduce((s, r) => s + r.transfer, 0)
  const products = new Map(assetMonths(preview, months, transactions, assets, unit).map(r => [r.position.asset.id, r]))

  const save = () => run(async () => {
    const record = { ...build(true), updatedAt: Date.now() }
    const day = lastDay(month) < today ? lastDay(month) : today
    const priced = record.prices.flatMap(p => {
      const a = assets.find(x => x.id === p.assetId)!
      return !a.priceDate || a.priceDate <= day ? [{ ...a, price: p.price, priceFx: p.fx, priceDate: day, updatedAt: Date.now() }] : []
    })
    done.current = true
    try { await saveMonth(record, priced) } catch (e) { done.current = false; throw e }
    toast(`${monthName(month)} kaydedildi`); navigate('/kapanis')
  })
  const discard = () => run(async () => { await db.meta.delete('draft:' + month); setForm(fresh()); setDirty(false) })

  return <>
    <Link to="/kapanis" className="link row"><ArrowLeft size={16} /> Bütün aylar</Link>
    <PageHeader title={monthName(month)} subtitle={previous ? `Açılış ${monthName(previous.month)} kapanışından gelir` : 'İlk ay: açılış değerlerini sen yazarsın'} />
    {draft && <Notice>Kaydedilmemiş taslak var. <button className="btn btn-ghost btn-sm" onClick={discard}>Taslağı bırak</button></Notice>}
    {previous && shiftMonth(previous.month, 1) !== month && <Notice>Önceki kapanış {monthName(previous.month)}. Aradaki aylar yazılmazsa getiri birden çok ayı kapsar.</Notice>}
    {result.gap !== null && Math.abs(result.gap) > 100 && <Notice>Eski programda bu ayın getirisi <Money value={saved!.statedReturn} signed /> yazıyor; bu değerlerle <Money value={result.result} signed /> çıkıyor. Yazılmamış bir katkı ya da çekim olabilir.</Notice>}

    <Card title="Hesaplar, dolar">
      {accounts.length ? <div className="table-wrap"><table className="table">
        <thead><tr><th>Hesap</th><th className="n">Açılış</th><th className="n">Katkı</th><th className="n">Çekim</th><th className="n">Transfer (+/−)</th><th className="n">Ay sonu değeri</th><th className="n">Getiri</th></tr></thead>
        <tbody>{accounts.map(a => {
          const f = form.rows[a.id]!, r = result.rows.find(x => x.accountId === a.id)
          return <tr key={a.id}><td><strong>{a.name}</strong><small>{a.assetClass}</small></td>
            <td className="n">{previous ? <Money value={opening(a.id)} /> : <NumberInput signed aria-label={`${a.name} açılış`} value={f.open} onChange={open => editRow(a.id, { open })} />}</td>
            <td><NumberInput aria-label={`${a.name} katkı`} value={f.contribution} onChange={contribution => editRow(a.id, { contribution })} /></td>
            <td><NumberInput aria-label={`${a.name} çekim`} value={f.withdrawal} onChange={withdrawal => editRow(a.id, { withdrawal })} /></td>
            <td><NumberInput signed aria-label={`${a.name} transfer`} value={f.transfer} onChange={transfer => editRow(a.id, { transfer })} /></td>
            <td><NumberInput signed aria-label={`${a.name} ay sonu değeri`} value={f.close} onChange={close => editRow(a.id, { close })} /></td>
            <td className="n">{r && written.has(a.id) ? <Money value={r.result} signed /> : '–'}</td></tr>
        })}</tbody>
        {!missing.length && preview.rows.length > 0 && <tfoot><tr><td>Toplam{result.property > 0 && <small>Mülk hariç</small>}</td><td className="n"><Money value={result.open} /></td><td className="n"><Money value={result.contribution} /></td><td className="n"><Money value={result.withdrawal} /></td>
          <td className="n"><Money value={transferTotal} /></td><td className="n"><Money value={result.close} /></td><td className="n"><Money value={result.result} signed /><small><Rate value={result.rate} /></small></td></tr></tfoot>}
      </table></div> : <Empty title="Önce bir hesap ekle">Hesaplar Ayarlar ekranından eklenir. <Link className="link" to="/ayarlar"><u>Ayarlar</u></Link></Empty>}
      {missing.length > 0 && <p className="field-hint">Toplam için ay sonu değeri bekleniyor: {missing.map(a => a.name).join(', ')}</p>}
      {Math.abs(transferTotal) > 0.01 && <Notice kind="error">Transferler birbirini götürmüyor; fark {plain(transferTotal, 2)} $. Giden hesapta eksi, gelen hesapta artı yaz.</Notice>}
      <p className="field-hint">Katkı dışarıdan gelen paradır; hesaplar arası taşıdığın parayı transfere yaz.</p>
    </Card>

    <Card title="Ürünler: önceki aya göre ve alıştan bugüne" action={<UnitToggle unit={unit} />}>
      <div className="form-grid" style={{ marginBottom: 'var(--space-4)' }}><Field label="Ay sonu USD/TL kuru" hint="TL fiyatlı ürünler ve TL sonuçlar için">{id => <NumberInput id={id} value={form.usdTry} onChange={usdTry => edit({ usdTry })} />}</Field></div>
      {held.length || products.size ? <Products rows={held.map(p => p.asset.id)} products={products} form={form} edit={editPrice} /> : <Empty title="Bu ayın sonunda elde ürün yok">Alışlarını İşlemler ekranından yaz.</Empty>}
    </Card>

    <Card title="Gelir ve gider, dolar"><div className="form-grid">
      <Field label="Maaş">{id => <NumberInput id={id} value={form.salary} onChange={salary => edit({ salary })} />}</Field>
      <Field label="Gider" hint={preview.salary !== null && <>Maaş − net katkı: {plain(preview.salary - result.contribution + result.withdrawal, 0)} $</>}>{id => <NumberInput id={id} value={form.expenses} onChange={expenses => edit({ expenses })} />}</Field>
      <Field label="Not">{id => <input id={id} className="input" maxLength={500} value={form.note} onChange={e => edit({ note: e.target.value })} />}</Field>
    </div></Card>
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions">
      {saved && <button className="btn btn-danger" style={{ marginRight: 'auto' }} onClick={() => setDeleting(true)}>Ayı sil</button>}
      <button className="btn btn-primary btn-lg" disabled={busy || !accounts.length} onClick={save}>{saved ? 'Değişiklikleri kaydet' : 'Ayı kapat'}</button>
    </div>
    {deleting && <Confirm title={`${monthName(month)} silinsin mi?`} action="Sil" onClose={() => setDeleting(false)} onConfirm={async () => { done.current = true; await deleteMonth(month); await db.meta.delete('draft:' + month); navigate('/kapanis') }}>
      Bu ayın hesap değerleri ve ürün fiyatları silinir. İşlemlerin kalır.</Confirm>}
  </>
}

function Products({ rows, products, form, edit }: { rows: string[]; products: Map<string, AssetMonth>; form: Form; edit: (id: string, patch: Partial<{ price: string; fx: string }>) => void }) {
  const { unit } = useData()
  const ids = [...new Set([...rows, ...products.keys()])]
  const list = ids.flatMap(id => products.get(id) ?? [])
  const sum = (pick: (r: AssetMonth) => number | null) => list.every(r => pick(r) !== null) ? list.reduce((s, r) => s + pick(r)!, 0) : null
  return <div className="table-wrap"><table className="table">
    <thead><tr><th>Ürün</th><th className="n">Adet</th><th className="n">Ay sonu fiyatı</th><th className="n">Değer</th><th className="n">Önceki aya göre</th><th className="n">Alıştan bugüne</th><th className="n">Temettü, bu ay</th><th className="n">Satış ve temettü dahil</th></tr></thead>
    <tbody>{list.map(({ position: p, change, changeRate, income }) => {
      const a = p.asset, f = form.prices[a.id]!, other = a.currency !== 'USD' && a.currency !== 'TRY'
      return <tr key={a.id}><td><strong>{a.ticker}</strong><small>{a.name}</small></td><td className="n">{plain(p.quantity, 4)}</td>
        <td>{p.quantity > 0 ? <div className="row" style={{ justifyContent: 'flex-end' }}>
          {other && <NumberInput aria-label={`${a.ticker}, 1 USD kaç ${a.currency}`} placeholder={`USD/${a.currency}`} value={f.fx} onChange={fx => edit(a.id, { fx })} />}
          <NumberInput aria-label={`${a.ticker} ay sonu fiyatı`} value={f.price} onChange={price => edit(a.id, { price })} /><span className="subtle">{a.currency}</span></div> : <span className="subtle">Satıldı</span>}</td>
        <td className="n"><Money value={p.value} unit={unit} /></td>
        <td className="n"><Money value={change} unit={unit} signed /><small><Rate value={changeRate} /></small></td>
        <td className="n"><Money value={p.unrealised} unit={unit} signed /><small><Rate value={p.unrealisedRate} /></small></td>
        <td className="n"><Money value={income} unit={unit} /></td><td className="n"><strong><Money value={p.total} unit={unit} signed /></strong></td></tr>
    })}</tbody>
    <tfoot><tr><td colSpan={3}>Toplam</td><td className="n"><Money value={sum(r => r.position.value)} unit={unit} /></td><td className="n"><Money value={sum(r => r.change)} unit={unit} signed /></td>
      <td className="n"><Money value={sum(r => r.position.unrealised)} unit={unit} signed /></td><td className="n"><Money value={sum(r => r.income)} unit={unit} /></td><td className="n"><Money value={sum(r => r.position.total)} unit={unit} signed /></td></tr></tfoot>
  </table><p className="field-hint">Çizgi (–), sonucu bulmak için bir fiyat ya da kur eksik demektir. Ay içindeki alış ve satışlar aylık değişime kâr olarak girmez.</p></div>
}
