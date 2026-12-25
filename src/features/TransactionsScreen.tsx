import { useState } from 'react'
import { dateName, useData } from '../app/data'
import { useRates } from '../app/rates'
import { toast } from '../app/toast'
import { Card, Confirm, Dialog, Empty, Field, Notice, NumberInput, PageHeader } from '../components/ui'
import { useAction } from '../components/useAction'
import { deleteTransaction, saveTransaction } from '../db/repo'
import { rateOn } from '../engine/market'
import { parseInput, plain, readAs, usd } from '../engine/numbers'
import { byDate, computePositions } from '../engine/positions'
import { ASSET_CLASSES, ASSET_TYPES, TX_TYPES, type Account, type Asset, type Transaction, type TxType } from '../engine/types'
import { TradesCard } from './AssetCharts'
import { PeriodCard } from './PeriodCard'
import { LedgerRow } from './LedgerRow'
import { TYPE_NAMES } from './typeNames'

const PAGE = 30
const CURRENCIES = ['USD', 'TRY', 'EUR', 'GBP']
/** Birden çok seçenek varsa seçim kullanıcınındır; yanlış hesaba yazılmasın. */
const only = (list: { id: string }[]) => list.length > 1 ? '' : list[0]?.id ?? 'new'

export default function TransactionsScreen() {
  const { transactions, assets } = useData()
  const [editing, setEditing] = useState<Transaction | 'new' | null>(null)
  const [type, setType] = useState('')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const q = query.trim().toLocaleLowerCase('tr-TR')
  const names = new Map(assets.map(a => [a.id, `${a.ticker} ${a.name}`.toLocaleLowerCase('tr-TR')]))
  const list = transactions
    .filter(t => (!type || t.type === type) && (!q || (names.get(t.assetId ?? '') ?? '').includes(q) || t.note.toLocaleLowerCase('tr-TR').includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq)
  return <>
    <PageHeader title="İşlemler" subtitle={`${transactions.length} kayıt`}><button className="btn btn-primary" onClick={() => setEditing('new')}>Yeni işlem</button></PageHeader>
    <div className="row wrap">
      <input className="input" style={{ maxWidth: 260 }} type="search" placeholder="Ürün ya da not ara" aria-label="Ara" value={query} onChange={e => { setQuery(e.target.value); setLimit(PAGE) }} />
      <select className="select" style={{ width: 'auto' }} aria-label="İşlem türü" value={type} onChange={e => { setType(e.target.value); setLimit(PAGE) }}>
        <option value="">Bütün türler</option>{TX_TYPES.map(t => <option key={t} value={t}>{TYPE_NAMES[t]}</option>)}
      </select>
    </div>
    <Card>
      {list.length ? <div className="list">{list.slice(0, limit).map(t => <LedgerRow key={t.id} t={t} onOpen={() => setEditing(t)} />)}</div>
        : <Empty title={transactions.length ? 'Eşleşen işlem yok' : 'Henüz işlem yok'}>{transactions.length ? 'Aramayı ya da türü değiştir.' : 'Hisse, fon ya da altın alışını tarihi, fiyatı ve o günkü kuruyla yaz.'}</Empty>}
      {list.length > limit && <button className="btn btn-ghost btn-block" onClick={() => setLimit(limit + PAGE)}>Daha fazla göster ({list.length - limit})</button>}
    </Card>
    <PeriodCard />
    <TradesCard transactions={list} />
    {editing && <TransactionForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
  </>
}

function TransactionForm({ initial, onClose }: { initial: Transaction | null; onClose: () => void }) {
  const { accounts, assets, transactions, today } = useData()
  const rates = useRates()
  const sorted = [...assets].sort((a, b) => a.ticker.localeCompare(b.ticker, 'tr'))
  const [f, setF] = useState(() => ({
    type: initial?.type ?? 'buy' as TxType, date: initial?.date ?? today,
    accountId: initial?.accountId ?? only(accounts), accountName: '', accountClass: 'Diğer',
    toAccountId: initial?.toAccountId ?? '', assetId: initial?.assetId ?? only(sorted),
    ticker: '', name: '', assetClass: 'ABD hissesi', newCurrency: 'USD',
    quantity: initial ? plain(initial.quantity, 10) : '', price: initial ? plain(initial.price, 10) : '',
    fee: initial?.fee ? plain(initial.fee, 10) : '', currency: initial?.currency ?? 'USD',
    fx: initial && initial.currency !== 'USD' ? plain(initial.fx, 10) : '', // null: elle yazılmadı, günün kuru gösterilir.
    usdTry: initial ? initial.usdTry ? plain(initial.usdTry, 10) : '' : null as string | null,
    note: initial?.note ?? '',
  }))
  const [deleting, setDeleting] = useState(false)
  const { error, busy, run } = useAction()
  const set = (patch: Partial<typeof f>) => setF(v => ({ ...v, ...patch }))
  const withAsset = ASSET_TYPES.includes(f.type)
  const single = !withAsset || f.type === 'income'
  const asset = withAsset ? assets.find(a => a.id === f.assetId) : undefined
  // Eski kaydın para birimi korunur; ürün değişirse ürününki geçerlidir.
  const currency = !withAsset ? f.currency : f.assetId === 'new' ? f.newCurrency : initial && initial.assetId === f.assetId ? initial.currency : asset?.currency ?? 'USD'
  const other = currency !== 'USD' && currency !== 'TRY'
  const official = rateOn(rates, f.date), usdTry = f.usdTry ?? (official ? plain(official.rate, 6) : '')
  const lira = usdTry.trim() ? parseInput(usdTry) : null
  const fx = currency === 'USD' ? 1 : currency === 'TRY' ? lira : parseInput(f.fx)
  const quantity = parseInput(f.quantity), price = single ? 1 : parseInput(f.price), fee = f.fee.trim() ? parseInput(f.fee) : 0
  const total = quantity !== null && price !== null && fx ? quantity * price / fx : null

  const held = f.type === 'sell' && asset ? computePositions(transactions.filter(t => t.assetId === asset.id && t.date <= f.date && t.id !== initial?.id), [asset])[0]!.quantity : null
  /** Ürün en son hangi hesapta işlem gördüyse o hesap gelir. */
  const pick = (assetId: string) => {
    const last = transactions.filter(t => t.assetId === assetId).sort(byDate).at(-1)
    set(last ? { assetId, accountId: last.accountId } : { assetId })
  }

  const save = () => run(async () => {
    if (withAsset && !f.assetId) throw new Error('Ürünü seç.')
    if (!f.accountId) throw new Error('Hesabı seç.')
    if (quantity === null || quantity < 0) throw new Error(single ? 'Tutarı yaz.' : 'Adedi yaz.')
    if (price === null || price < 0) throw new Error('Birim fiyatı yaz.')
    if (fee === null || fee < 0) throw new Error('Komisyon okunamadı.')
    if (usdTry.trim() && !(lira && lira > 0)) throw new Error('USD/TL kuru okunamadı.')
    if (!fx || fx <= 0) throw new Error(currency === 'TRY' ? 'TL işlemde o günkü USD/TL kuru gerekli.' : `1 USD kaç ${currency}, yaz.`)
    const now = Date.now()
    let account: Account | undefined, created: Asset | undefined
    if (f.accountId === 'new') {
      const name = f.accountName.trim()
      if (!name) throw new Error('Hesap adını yaz.')
      if (accounts.some(a => a.name.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'))) throw new Error('Bu adda bir hesap var.')
      account = { id: crypto.randomUUID(), name, assetClass: f.accountClass, tlShare: null, updatedAt: now }
    }
    if (withAsset && f.assetId === 'new') {
      const ticker = f.ticker.trim()
      if (!ticker) throw new Error('Ürünün kodunu yaz.')
      if (assets.some(a => a.ticker.toLocaleLowerCase('tr-TR') === ticker.toLocaleLowerCase('tr-TR'))) throw new Error('Bu kodda bir ürün var; listeden seç.')
      created = { id: crypto.randomUUID(), ticker, name: f.name.trim() || ticker, assetClass: f.assetClass, currency, price: null, priceFx: 1, priceDate: null, updatedAt: now }
    }
    await saveTransaction({
      id: initial?.id ?? crypto.randomUUID(), date: f.date, type: f.type, accountId: account?.id ?? f.accountId,
      toAccountId: f.type === 'transfer' ? f.toAccountId || null : null, assetId: withAsset ? created?.id ?? f.assetId : null,
      quantity, price, fee: withAsset ? fee : 0, currency, fx, usdTry: lira, note: f.note.trim(), seq: initial?.seq ?? now, updatedAt: now,
    }, created, account)
    toast('İşlem kaydedildi'); onClose()
  })

  return <Dialog title={initial ? 'İşlemi düzenle' : 'Yeni işlem'} wide onClose={onClose}>
    <div className="segmented" role="group" aria-label="İşlem türü">{TX_TYPES.map(t => <button key={t} aria-pressed={f.type === t} onClick={() => set({ type: t })}>{TYPE_NAMES[t]}</button>)}</div>
    {f.type === 'snapshot' && <p className="muted">Devir, bir ürünün geçmişini tek tek yazmak yerine o günkü adedi ve ortalama maliyetiyle başlatır. Daha eski işlemlerin yerine geçer.</p>}
    <div className="form-grid">
      <Field label="Tarih">{id => <input id={id} className="input" type="date" max={today} value={f.date} onChange={e => set({ date: e.target.value })} />}</Field>
      {withAsset && <Field label="Ürün">{id => <select id={id} className="select" value={f.assetId} onChange={e => pick(e.target.value)}>
        {!f.assetId && <option value="">Seç</option>}{sorted.map(a => <option key={a.id} value={a.id}>{a.ticker} · {a.name}</option>)}<option value="new">Yeni ürün…</option></select>}</Field>}
      {withAsset && f.assetId === 'new' && <>
        <Field label="Kod" hint="AAPL, ALTIN gibi">{id => <input id={id} className="input" autoCapitalize="characters" value={f.ticker} onChange={e => set({ ticker: e.target.value })} />}</Field>
        <Field label="Ad">{id => <input id={id} className="input" value={f.name} onChange={e => set({ name: e.target.value })} />}</Field>
        <Field label="Tür">{id => <select id={id} className="select" value={f.assetClass} onChange={e => set({ assetClass: e.target.value })}>{ASSET_CLASSES.map(c => <option key={c}>{c}</option>)}</select>}</Field>
        <Field label="Fiyatının para birimi">{id => <select id={id} className="select" value={f.newCurrency} onChange={e => set({ newCurrency: e.target.value })}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select>}</Field>
      </>}
      <Field label={f.type === 'transfer' ? 'Çıkan hesap' : 'Hesap'}>{id => <select id={id} className="select" value={f.accountId} onChange={e => set({ accountId: e.target.value })}>
        {!f.accountId && <option value="">Seç</option>}{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="new">Yeni hesap…</option></select>}</Field>
      {f.accountId === 'new' && <>
        <Field label="Yeni hesabın adı">{id => <input id={id} className="input" value={f.accountName} onChange={e => set({ accountName: e.target.value })} />}</Field>
        <Field label="Hesabın sınıfı">{id => <select id={id} className="select" value={f.accountClass} onChange={e => set({ accountClass: e.target.value })}>{ASSET_CLASSES.map(c => <option key={c}>{c}</option>)}</select>}</Field>
      </>}
      {f.type === 'transfer' && <Field label="Giren hesap">{id => <select id={id} className="select" value={f.toAccountId} onChange={e => set({ toAccountId: e.target.value })}>
        <option value="">Seç</option>{accounts.filter(a => a.id !== f.accountId).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}</Field>}
      {!withAsset && <Field label="Para birimi">{id => <select id={id} className="select" value={f.currency} onChange={e => set({ currency: e.target.value })}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select>}</Field>}
      <Field label={single ? `Tutar (${currency})` : 'Adet'} hint={[held !== null && `Elde ${plain(held, 8)}`, readAs(f.quantity)].filter(Boolean).join('. ') || undefined}>{id => <NumberInput id={id} value={f.quantity} onChange={v => set({ quantity: v })} />}</Field>
      {!single && <Field label={f.type === 'snapshot' ? `Ortalama maliyet (${currency})` : `Birim fiyat (${currency})`} hint={readAs(f.price)}>{id => <NumberInput id={id} value={f.price} onChange={v => set({ price: v })} />}</Field>}
      {(f.type === 'buy' || f.type === 'sell') && <Field label={`Komisyon (${currency})`}>{id => <NumberInput id={id} value={f.fee} onChange={v => set({ fee: v })} />}</Field>}
      {other && <Field label={`1 USD kaç ${currency}`}>{id => <NumberInput id={id} value={f.fx} onChange={v => set({ fx: v })} />}</Field>}
      <Field label="O günkü USD/TL kuru" hint={official ? `TCMB satış, ${dateName(official.date)}: ${plain(official.rate, 4)}` : currency === 'TRY' ? 'Dolar karşılığı için gerekli' : 'TL kâr/zararını görmek için yaz'}>{id => <NumberInput id={id} value={usdTry} onChange={v => set({ usdTry: v })} />}</Field>
      <Field label="Not">{id => <input id={id} className="input" maxLength={500} value={f.note} onChange={e => set({ note: e.target.value })} />}</Field>
    </div>
    {total !== null && <p className="muted">Tutar: <strong>{usd(total, 2)}</strong>{lira ? `, ${plain(total * lira, 2)} ₺` : ''}</p>}
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions">
      {initial && <button className="btn btn-danger" style={{ marginRight: 'auto' }} onClick={() => setDeleting(true)}>Sil</button>}
      <button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" disabled={busy} onClick={save}>Kaydet</button>
    </div>
    {deleting && initial && <Confirm title="İşlem silinsin mi?" action="Sil" onClose={() => setDeleting(false)} onConfirm={async () => { await deleteTransaction(initial.id); onClose() }}>Maliyet ve kâr/zarar yeniden hesaplanır.</Confirm>}
  </Dialog>
}
