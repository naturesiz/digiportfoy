import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { monthName, useData } from '../app/data'
import { toast } from '../app/toast'
import { Dialog, Field, Notice, NumberInput } from '../components/ui'
import { useAction } from '../components/useAction'
import { applyBudget, deleteBudgetEntry, deleteBudgetItem, saveBudget, saveBudgetEntry, savePlan } from '../db/repo'
import { BUDGET_KINDS, budgetMonthOf, readBudgetSheets, type BudgetEntry, type BudgetImport, type BudgetItem, type BudgetKind } from '../engine/budget'
import { shiftMonth } from '../engine/months'
import { parseInput, plain } from '../engine/numbers'
import { isIsoDate } from '../engine/types'
import { readXlsx } from '../engine/xlsx'
import { KINDS, sign } from './budgetText'
import { useBudget } from './useBudget'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const ordered = (items: BudgetItem[]) => items.toSorted((a, b) => a.order - b.order)

export function EntryDialog({ entry, month, onClose }: { entry?: BudgetEntry; month: string; onClose: () => void }) {
  const { budgetItems, today, plans } = useData(), { linked } = useBudget()
  const lateDay = plans.find(p => p.id === 'budget')?.lateDay ?? null, items = ordered(budgetItems)
  const [date, setDate] = useState(entry?.date ?? (month === today.slice(0, 7) ? today : month + '-01'))
  const [itemId, setItemId] = useState(entry?.itemId ?? items.find(i => i.kind === 'expense' && !i.source)?.id ?? items[0]?.id ?? '')
  const [amount, setAmount] = useState(entry ? plain(entry.amount) : ''), [note, setNote] = useState(entry?.note ?? '')
  const [picked, setPicked] = useState<string | null>(entry?.month ?? null)
  const { error, busy, run } = useAction()
  const item = items.find(i => i.id === itemId), target = picked ?? (isIsoDate(date) && item ? budgetMonthOf(date, item.kind, lateDay) : month)
  const source = item && MONTH.test(target) ? linked(item, target) : null
  const save = () => run(async () => {
    const value = parseInput(amount)
    if (!isIsoDate(date)) throw new Error('Tarih okunamadı.')
    if (!item) throw new Error('Bir kalem seç.')
    if (value === null || value === 0) throw new Error('Tutar okunamadı.')
    if (!MONTH.test(target)) throw new Error('Bütçe ayı 2026-01 gibi yazılmalı.')
    await saveBudgetEntry({ id: entry?.id ?? crypto.randomUUID(), date, month: target, itemId, amount: value, note: note.trim(), updatedAt: Date.now() })
    toast('Kaydedildi'); onClose()
  })
  return <Dialog title={entry ? 'Kaydı düzelt' : 'Bütçeye kayıt ekle'} onClose={onClose}>
    <div className="form-grid">
      <Field label="Kalem">{id => <select id={id} className="select" value={itemId} onChange={e => setItemId(e.target.value)}>{BUDGET_KINDS.map(k => <optgroup key={k} label={KINDS[k]}>{items.filter(i => i.kind === k).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup>)}</select>}</Field>
      <Field label={`Tutar, ${item ? sign(item) : '₺'}`} hint="İade eksi yazılır">{id => <NumberInput id={id} signed value={amount} onChange={setAmount} />}</Field>
      <Field label="Tarih">{id => <input id={id} className="input" type="date" value={date} onChange={e => setDate(e.target.value)} />}</Field>
      <Field label="Hangi ayın bütçesi?" hint={target !== date.slice(0, 7) ? 'Ödeme ayından farklı' : undefined}>{id => <input id={id} className="input" type="month" value={target} onChange={e => setPicked(e.target.value)} />}</Field>
    </div>
    <Field label="Not">{id => <input id={id} className="input" maxLength={500} value={note} onChange={e => setNote(e.target.value)} />}</Field>
    {source && <Notice kind="info">{item!.name}, {monthName(target)} için {source === 'card' ? 'kart ekstresinden' : 'Kredi sayfasından'} okunuyor. Buraya yazdığın toplama eklenmez.</Notice>}
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions">
      {entry && <button className="btn btn-danger" disabled={busy} onClick={() => run(async () => { await deleteBudgetEntry(entry.id); toast('Kayıt silindi'); onClose() })}>Sil</button>}
      <button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" disabled={busy} onClick={save}>Kaydet</button></div>
  </Dialog>
}

export function PlanMonthDialog({ month, onClose }: { month: string; onClose: () => void }) {
  const { budgetItems, budgetMonths, unit } = useData(), { convert } = useBudget(), items = ordered(budgetItems)
  const textOf = (m: string) => Object.fromEntries((budgetMonths.find(b => b.month === m)?.lines ?? []).map(l => [l.itemId, plain(l.amount)]))
  const [text, setText] = useState<Record<string, string>>(() => textOf(month)), [rest, setRest] = useState(false)
  const saved = budgetMonths.find(m => m.month === month), [dollars, setDollars] = useState({ received: saved?.received ? plain(saved.received) : '', tax: saved?.tax ? plain(saved.tax) : '' })
  const { error, busy, run } = useAction()
  const previous = budgetMonths.filter(m => m.month < month && m.lines.length).map(m => m.month).sort().at(-1)
  const total = (k: BudgetKind) => items.filter(i => i.kind === k).reduce((s, i) => s + convert(parseInput(text[i.id] ?? '') ?? 0, i.currency, month), 0)
  const free = total('income') - total('expense') - total('saving'), year = month.slice(0, 4), left = 12 - Number(month.slice(5))
  const save = () => run(async () => {
    const lines = items.flatMap(i => {
      const raw = (text[i.id] ?? '').trim()
      if (!raw) return []
      const amount = parseInput(raw)
      if (amount === null || amount < 0) throw new Error(`“${i.name}” okunamadı.`)
      return amount ? [{ itemId: i.id, amount }] : []
    })
    const read = (raw: string, name: string) => { if (!raw.trim()) return undefined; const v = parseInput(raw); if (v === null || v < 0) throw new Error(`“${name}” okunamadı.`); return v || undefined }
    const own = { received: read(dollars.received, 'Ele geçen'), tax: read(dollars.tax, 'Vergi ve kesintiler') }
    const months = [month, ...rest ? Array.from({ length: left }, (_, k) => shiftMonth(month, k + 1)) : []]
    await saveBudget(months.map(m => { const kept = m === month ? own : { received: budgetMonths.find(b => b.month === m)?.received, tax: budgetMonths.find(b => b.month === m)?.tax }
      return { month: m, lines, ...kept.received !== undefined && { received: kept.received }, ...kept.tax !== undefined && { tax: kept.tax }, updatedAt: Date.now() } })); toast('Plan kaydedildi'); onClose()
  })
  return <Dialog title={`${monthName(month)} planı`} wide onClose={onClose}>
    <div className="row-between wrap"><span className="muted">Dağıtılacak: <strong className={Math.abs(free) < 1 ? '' : free < 0 ? 'down' : 'up'}>{plain(free, 0)} {unit === 'TRY' ? '₺' : '$'}</strong>{Math.abs(free) < 1 && total('income') > 0 && ' · gelirin tamamı dağıtıldı'}</span>
      {previous && <button className="btn btn-sm btn-secondary" onClick={() => setText(textOf(previous))}>{monthName(previous)} planını al</button>}</div>
    {BUDGET_KINDS.map(k => items.some(i => i.kind === k) && <fieldset key={k} className="plain-set"><legend className="section-title">{KINDS[k]}</legend><div className="form-grid">
      {items.filter(i => i.kind === k).map(i => <Field key={i.id} label={`${i.name}, ${sign(i)}`}>{id => <NumberInput id={id} value={text[i.id] ?? ''} onChange={v => setText(t => ({ ...t, [i.id]: v }))} />}</Field>)}</div></fieldset>)}
    <fieldset className="plain-set"><legend className="section-title">Gerçekleşen gelir, dolar</legend><div className="form-grid">
      <Field label="Ele geçen, $" hint="Boşsa kayıtlardaki gelirden bulunur">{id => <NumberInput id={id} value={dollars.received} onChange={received => setDollars(d => ({ ...d, received }))} />}</Field>
      <Field label="Vergi ve kesintiler, $">{id => <NumberInput id={id} value={dollars.tax} onChange={tax => setDollars(d => ({ ...d, tax }))} />}</Field></div></fieldset>
    {left > 0 && <label className="row"><input type="checkbox" checked={rest} onChange={e => setRest(e.target.checked)} /><span>{year} sonuna kadar her aya aynısını yaz</span></label>}
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" disabled={busy} onClick={save}>Kaydet</button></div>
  </Dialog>
}

export function ItemsDialog({ onClose }: { onClose: () => void }) {
  const { budgetItems, plans } = useData()
  const [items, setItems] = useState(() => ordered(budgetItems)), [late, setLate] = useState(() => { const d = plans.find(p => p.id === 'budget')?.lateDay; return d ? String(d) : '' })
  const { error, busy, run } = useAction()
  const set = (id: string, change: Partial<BudgetItem>) => setItems(list => list.map(i => i.id === id ? { ...i, ...change } : change.source && i.source === change.source ? { ...i, source: null } : i))
  const save = () => run(async () => {
    const day = late.trim() ? Number(late) : null
    if (day !== null && !(Number.isInteger(day) && day >= 1 && day <= 31)) throw new Error('Gün 1 ile 31 arasında olmalı.')
    const named = items.map(i => ({ ...i, name: i.name.trim() }))
    if (named.some(i => !i.name)) throw new Error('Adı boş kalem var.')
    const before = new Map(budgetItems.map(i => [i.id, JSON.stringify(i)])), changed = named.filter(i => before.get(i.id) !== JSON.stringify(i))
    await saveBudget([], changed.map(i => ({ ...i, updatedAt: Date.now() })))
    await savePlan({ ...plans.find(p => p.id === 'budget'), id: 'budget', lateDay: day, updatedAt: Date.now() }); toast('Kaydedildi'); onClose()
  })
  const remove = (item: BudgetItem) => run(async () => { if (budgetItems.some(i => i.id === item.id)) await deleteBudgetItem(item.id); setItems(list => list.filter(i => i.id !== item.id)) })
  return <Dialog title="Bütçe kalemleri" wide onClose={onClose}>
    <p className="muted">Kart ekstresine ya da krediye bağlanan kalemin gerçekleşeni kendiliğinden gelir; elle yazman gerekmez ve iki kez sayılmaz.</p>
    {BUDGET_KINDS.map(k => <fieldset key={k} className="plain-set"><legend className="section-title">{KINDS[k]}</legend>
      {items.filter(i => i.kind === k).map(i => <div className="item-row" key={i.id}>
        <input className="input" aria-label="Kalemin adı" maxLength={100} value={i.name} onChange={e => set(i.id, { name: e.target.value })} />
        <select className="select" aria-label={`${i.name} para birimi`} value={i.currency} onChange={e => set(i.id, { currency: e.target.value as BudgetItem['currency'] })}><option value="TRY">₺</option><option value="USD">$</option></select>
        {k === 'expense' && <select className="select" aria-label={`${i.name} nereden gelir`} value={i.source ?? ''} onChange={e => set(i.id, { source: (e.target.value || null) as BudgetItem['source'] })}><option value="">Elle</option><option value="card">Kart ekstresi</option><option value="loan">Kredi taksiti</option></select>}
        <button className="icon-btn" aria-label={`${i.name} kalemini sil`} disabled={busy} onClick={() => remove(i)}><Trash2 /></button>
      </div>)}
      <button className="btn btn-sm btn-secondary" onClick={() => setItems(list => [...list, { id: crypto.randomUUID(), name: '', kind: k, currency: 'TRY', source: null, order: Math.max(0, ...list.map(i => i.order)) + 1, updatedAt: 0 }])}>{KINDS[k]} kalemi ekle</button>
    </fieldset>)}
    <Field label="Gelir ayın kaçından sonra gelecek ayın sayılır?" hint="Boşsa geldiği ayın geliridir">{id => <input id={id} className="input num" inputMode="numeric" value={late} onChange={e => setLate(e.target.value)} />}</Field>
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" disabled={busy} onClick={save}>Kaydet</button></div>
  </Dialog>
}

export function ImportBudgetDialog({ onClose }: { onClose: () => void }) {
  const { today } = useData()
  const [file, setFile] = useState<BudgetImport | null>(null), { error, busy, run } = useAction()
  return <Dialog title="Excel bütçe dosyasını aç" onClose={onClose}>
    <p className="muted">Plan ve kayıt sayfaları okunur. Dosya cihazından çıkmaz. Yeni dosya önceki dosyanın yerine geçer; uygulamada yazdığın ve düzelttiğin kayıtlar kalır.</p>
    <Field label="Excel dosyası (.xlsx)">{id => <input id={id} type="file" accept=".xlsx" disabled={busy} onChange={e => { const f = e.target.files?.[0]; setFile(null); if (f) void run(async () => setFile(readBudgetSheets(await readXlsx(await f.arrayBuffer()), today))) }} />}</Field>
    {file && <Notice kind="info"><strong>{monthName(file.first)} – {monthName(file.last)}</strong><br />{plain(file.budgetItems.length)} kalem, {plain(file.budgetMonths.length)} aylık plan, {plain(file.budgetEntries.length)} kayıt.
      {file.skipped > 0 && ` Tutarı boş ${plain(file.skipped)} satır alınmaz.`}{file.dropped.length > 0 && ` Geliri ve gideri tamamlanmamış ayların kayıtları alınmaz: ${monthName(file.dropped[0]!)}${file.dropped.length > 1 ? ' ve sonrası' : ''}.`}</Notice>}
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
      <button className="btn btn-primary" disabled={!file || busy} onClick={() => run(async () => { const kept = await applyBudget(file!); toast(kept ? `Yüklendi; elle değiştirdiğin ${kept} kayıt korundu` : 'Bütçe yüklendi'); onClose() })}>Yükle</button></div>
  </Dialog>
}
