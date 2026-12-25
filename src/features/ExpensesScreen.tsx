import { useMemo, useState } from 'react'
import { amount, dateName, monthName, shortMonth, signedAmount, useData } from '../app/data'
import { toast } from '../app/toast'
import { TimeChart } from '../components/charts'
import { PieChart, StackChart } from '../components/diagrams'
import { usePeriod } from '../components/period'
import { AnalysisHeader, FromFile } from '../components/PlanForm'
import { Card, Confirm, Dialog, Empty, Field, Money, Notice, Stat } from '../components/ui'
import { useAction } from '../components/useAction'
import { deleteExpenses, saveExpenses } from '../db/repo'
import { expenseMonths, expensesBy, hasSpending, NO_CATEGORY, purchases, readExpenseCsv, readExpenseJson, readExpenseSheet, tidyHolders, type ExpensePlan } from '../engine/expenses'
import { usdTryRates } from '../engine/market'
import { compact, percent, plain, usd } from '../engine/numbers'
import type { ExpenseMonth } from '../engine/plans'
import { readXlsx } from '../engine/xlsx'

const GROUPS = [['category', 'Kategori'], ['holder', 'Kart sahibi'], ['card', 'Kart']] as const
const lira = (v: number) => amount(v, 'TRY')
const KIND = { spend: null, payment: 'Kart ödemesi', planned: 'Gelecek taksit' }
const day = (date: string, month: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) ? dateName(date) : date || monthName(month)
const PAGE = 25, fold = (s: string) => s.toLocaleLowerCase('tr')

export default function ExpensesScreen() {
  const { expenses: records, results, meta, today, unit, usdTry, lira: closing } = useData()
  const [open, setOpen] = useState<'import' | 'clear' | null>(null)
  const [picked, setPicked] = useState('12')
  const [query, setQuery] = useState(''), [limit, setLimit] = useState(PAGE)
  const [group, setGroup] = useState<'category' | 'holder' | 'card'>('category')
  const [holder, setHolder] = useState(''), [category, setCategory] = useState('')
  const expenses = useMemo(() => tidyHolders(records), [records])
  const holders = [...new Set(expenses.flatMap(m => m.rows.flatMap(r => r.holder ?? [])))].sort((a, b) => a.localeCompare(b, 'tr'))
  /** Kart sahibi ve kategori süzgeci bütün sayfaya uygulanır; ay kapanışıyla karşılaştırma hep hepsini sayar. */
  const byHolder = holder ? expenses.map(m => ({ ...m, rows: m.rows.filter(r => r.holder === holder) })) : expenses
  const wanted = category ? byHolder.map(m => ({ ...m, rows: m.rows.filter(r => (r.category ?? NO_CATEGORY) === category) })) : byHolder
  // Süzgeçte harcaması olmayan ay da sıfırla görünür: çizgi ve ortalama atlamasın.
  const months = new Set(expenses.filter(hasSpending).map(m => m.month)), inSpan = (list: ExpenseMonth[]) => { const all = list.filter(m => months.has(m.month)).toSorted((a, b) => a.month < b.month ? -1 : 1); return picked === '12' ? all.slice(-12) : picked === 'all' ? all : all.filter(m => m.month.startsWith(picked)) }
  const summary = expenseMonths(wanted, usdTryRates, results), spent = summary.filter(s => months.has(s.month)), planned = summary.filter(s => s.planned > 0 && s.month >= today.slice(0, 7))
  const whole = expenseMonths(expenses, usdTryRates, results).filter(s => months.has(s.month))
  const shown = inSpan(wanted), span = spent.filter(s => shown.some(m => m.month === s.month))
  // Ortalaması henüz yayınlanmamış ay bugünün kuruyla çevrilir.
  const rates = { ...usdTryRates, ...usdTry && Object.fromEntries(expenses.filter(m => !usdTryRates[m.month]).map(m => [m.month, { average: usdTry, end: usdTry }])) }
  /** TL tutarın seçilen para birimindeki hâli. */
  const own = (v: number, month: string) => unit === 'TRY' ? v : rates[month] ? v / rates[month].average : 0
  const write = (v: number) => amount(v, unit), other = (tl: number, month: string) => unit === 'TRY' ? rates[month] ? usd(tl / rates[month].average) : undefined : lira(tl)
  // Kategori halkası her zaman bütün kategorileri gösterir; seçilen yalnız kalınlaşır.
  const groups = expensesBy(inSpan(group === 'category' ? byHolder : wanted), group, rates).map(g => ({ name: g.label, value: unit === 'TRY' ? g.tl : g.usd ?? 0 })), total = groups.reduce((s, g) => s + Math.max(0, g.value), 0), back = groups.filter(g => g.value <= -0.5)
  // Halka ile sütunlarda aynı kategori aynı renktedir: ikisi de seçilen dönemin sırasını kullanır.
  const lead = expensesBy(inSpan(byHolder), 'category', rates).filter(g => g.tl > 0).slice(0, 5).map(g => g.label)
  const stacked = inSpan(byHolder).map(m => { const list = expensesBy([m], 'category', rates).map(g => ({ name: g.label, value: unit === 'TRY' ? g.tl : g.usd ?? 0 })), parts = lead.map(n => list.find(g => g.name === n)?.value ?? 0), all = list.reduce((s, g) => s + g.value, 0)
    return { label: shortMonth(m.month), parts: [...parts, all - parts.reduce((s, v) => s + v, 0)], tip: <><strong>{write(all)}</strong>{list.slice(0, 5).map(g => <span key={g.name} style={{ display: 'block' }}>{g.name} {write(g.value)}</span>)}{monthName(m.month)}</> } })
  const rows = purchases(shown.flatMap(m => m.rows.filter(r => r.kind === 'spend').map(r => ({ ...r, month: m.month, own: own(r.amount, m.month) })))).toSorted((a, b) => b.own - a.own).slice(0, 10)
  const words = fold(query).split(/\s+/).filter(Boolean)
  const found = wanted.toSorted((a, b) => b.month.localeCompare(a.month)).filter(m => picked === 'all' || shown.some(x => x.month === m.month)).flatMap(m => m.rows.map(r => ({ ...r, month: m.month, own: own(r.amount, m.month) })).toSorted((a, b) => b.date.localeCompare(a.date)))
    .filter(r => { const text = fold([r.text, r.category, r.card, r.holder, monthName(r.month)].filter(Boolean).join(' ')); return words.every(w => text.includes(w)) })
  const last = spent.at(-1), sum = span.reduce((s, m) => s + own(m.tl, m.month), 0), refunds = span.reduce((s, m) => s + own(m.refunds, m.month), 0), before = spent.at(-2)
  const compared = whole.filter(s => s.recorded !== null), comparing = usePeriod(compared.map(s => s.month))
  const spanName = picked === '12' ? `Son ${Math.min(12, months.size)} ay` : picked === 'all' ? 'Hepsi' : picked.length === 4 ? picked : monthName(picked), top = expensesBy(shown, 'category', rates)[0], filtered = holder || category
  const demo = meta.get('demo') === true
  return <>
    <AnalysisHeader title="Harcama" subtitle="Kart hareketlerinden, para nereye gidiyor"><button className="btn btn-primary btn-sm" disabled={demo} onClick={() => setOpen('import')}>Döküm yükle</button></AnalysisHeader>
    {!last ? <Card><Empty title="Kart hareketi yok">Excel ya da CSV dökümünü yükle. Tarih, Açıklama, Tutar (TL) ve Dönem sütunları gerekiyor. <FromFile /></Empty></Card> : <>
      <div className="controls spaced">
        <select className="select" style={{ width: 'auto' }} aria-label="Dönem" value={picked} onChange={e => setPicked(e.target.value)}>
          <option value="12">Son {Math.min(12, months.size)} ay</option>{[...new Set([...months].map(m => m.slice(0, 4)))].sort().reverse().map(y => <option key={y}>{y}</option>)}<option value="all">Hepsi</option>{[...months].sort().reverse().map(m => <option key={m} value={m}>{monthName(m)}</option>)}</select>
        {holders.length > 1 && <select className="select" style={{ width: 'auto' }} aria-label="Kart sahibi" value={holder} onChange={e => { setHolder(e.target.value); setCategory('') }}><option value="">Bütün kart sahipleri</option>{holders.map(h => <option key={h}>{h}</option>)}</select>}
        <select className="select" style={{ width: 'auto' }} aria-label="Kategori" value={category} onChange={e => setCategory(e.target.value)}><option value="">Bütün kategoriler</option>{expensesBy(byHolder, 'category', rates).map(g => <option key={g.label}>{g.label}</option>)}</select>
        {filtered && <button className="btn btn-sm btn-ghost" onClick={() => { setHolder(''); setCategory('') }}>Süzgeci kaldır</button>}
      </div>
      <div className="grid grid-3 pairs-narrow">
        <Stat label={spanName} hint={span.length > 1 ? `${monthName(span[0]!.month)} – ${monthName(span.at(-1)!.month)}` : span[0] && other(span[0].tl, span[0].month)}>{write(sum)}</Stat>
        <Stat label="Aylık ortalama" hint={`${span.length} ay`}>{write(sum / Math.max(1, span.length))}</Stat>
        <Stat label="En çok harcanan" hint={top ? write(unit === 'TRY' ? top.tl : top.usd ?? 0) : 'Bu seçimde harcama yok'}>{top?.label ?? '–'}</Stat>
        <Stat label={`Son ay, ${monthName(last.month)}`} hint={before && before.tl > 0 ? `Önceki aya göre ${percent(own(last.tl, last.month) / own(before.tl, before.month) - 1)}` : other(last.tl, last.month)}>{write(own(last.tl, last.month))}</Stat>
        <Stat label="İadeler" hint="Toplamdan düşülmüştür">{write(Math.abs(refunds))}</Stat>
        <Stat label="Sıradaki taksitler" hint={planned.length ? `${monthName(planned[0]!.month)} – ${monthName(planned.at(-1)!.month)}` : 'Kayıtlı taksit yok'}>{write(planned.reduce((s, m) => s + own(m.planned, m.month), 0))}</Stat>
      </div>
      <Card title={`Ay ay harcama, ${unit === 'TRY' ? '₺' : '$'}`}><TimeChart kind="bars" neutral label="Aylık kart harcaması" format={compact}
        points={spent.map(s => ({ label: shortMonth(s.month), value: own(s.tl, s.month), tip: <><strong>{write(own(s.tl, s.month))}</strong>{other(s.tl, s.month)}<br />{monthName(s.month)}</> }))} />
        <p className="field-hint">{filtered && `Yalnız ${[holder, category].filter(Boolean).join(', ')}. `}İadeler düşülmüştür. Kart borcu ödemesi ve gelecek taksitler sayılmaz.</p></Card>
      <Card title={`Nereye gitti? ${spanName}`}>
        <div className="segmented" role="group" aria-label="Gruplama" style={{ marginBottom: 'var(--space-3)' }}>{GROUPS.map(([k, label]) => <button key={k} aria-pressed={group === k} onClick={() => setGroup(k)}>{label}</button>)}</div>
        {total > 0 ? <PieChart label="Harcamanın dağılımı" slices={groups.filter(g => g.value > 0)} format={write} total={write(total)} {...group === 'category' ? { picked: category, onPick: (n: string) => setCategory(c => c === n ? '' : n) } : {}} /> : <p className="muted">Bu seçimde harcama yok.</p>}
        {total > 0 && back.length > 0 && !filtered && <p className="field-hint">Halkaya eksi tutar çizilmez. {back.map(g => `${g.name} ${write(g.value)}`).join(', ')} eklenince toplam {write(groups.reduce((s, g) => s + g.value, 0))} olur; üstteki tutar budur.</p>}
        {group === 'category' && <p className="field-hint">Bir kategoriye dokununca bütün sayfa yalnız onu gösterir; yeniden dokununca hepsi döner.</p>}
      </Card>
      {stacked.length > 1 && <Card title="Kategoriler ay ay"><StackChart label="Aylara göre kategoriler" names={[...lead, 'Ötekiler']} colors={[...lead.map((_, i) => `cat-${i + 1}`), 'text-3']} columns={stacked} format={compact} /></Card>}
      {planned.length > 0 && <Card title="Gelecek taksitler"><TimeChart kind="bars" neutral label="Aylara göre gelecek taksitler" format={compact} height={180}
        points={planned.map(s => ({ label: shortMonth(s.month), value: own(s.planned, s.month), tip: <><strong>{write(own(s.planned, s.month))}</strong>{monthName(s.month)}</> }))} /></Card>}
      <Card title={`En büyük harcamalar, ${spanName}`}><div className="table-wrap"><table className="table"><tbody>{rows.map((r, i) => <tr key={i}><td><strong>{r.text}</strong><small>{[day(r.date, r.month), r.category, r.parts > 1 ? `${r.parts} taksidin toplamı` : r.parts === 1 && 'tek taksidi bu dönemde'].filter(Boolean).join(' · ')}</small></td><td className="n">{write(r.own)}</td></tr>)}</tbody></table></div></Card>
      <Card title={`Hareketler, ${spanName}`}>
        <Field label="Ara" hint="Açıklama, kategori, kart ya da ay; örneğin “market mart”">{id => <input id={id} className="input" type="search" value={query} onChange={e => { setQuery(e.target.value); setLimit(PAGE) }} />}</Field>
        <p className="muted" role="status">{found.length ? `${plain(found.length)} hareket, harcama toplamı ${write(found.filter(r => r.kind === 'spend').reduce((s, r) => s + r.own, 0))}` : 'Aradığın gibi hareket yok.'}</p>
        <div className="table-wrap"><table className="table"><tbody>{found.slice(0, limit).map((r, i) => <tr key={i}><td><strong>{r.text}</strong><small>{[day(r.date, r.month), r.category, KIND[r.kind], r.installment && `${r.installment} taksit`].filter(Boolean).join(' · ')}</small></td><td className="n"><Money value={r.own} /></td></tr>)}</tbody></table></div>
        {found.length > limit && <button className="btn btn-sm btn-secondary" onClick={() => setLimit(n => n + PAGE)}>{Math.min(PAGE, found.length - limit)} hareket daha</button>}
      </Card>
      {compared.length > 0 && <Card title="Ay kapanışındaki giderle karşılaştırma">{comparing.picker && <div className="controls spaced">{comparing.picker}</div>}<div className="table-wrap"><table className="table">
        <thead><tr><th>Ay</th><th className="n">Karttan</th><th className="n">Kapanışta yazdığın</th><th className="n">Fark</th></tr></thead>
        <tbody>{compared.filter(s => comparing.shows(s.month)).toReversed().map(s => ({ ...s, card: s.usd === null ? null : unit === 'TRY' ? s.tl : s.usd, mine: unit === 'TRY' ? s.recorded! * (closing?.average(s.month) ?? NaN) : s.recorded! })).map(s => <tr key={s.month}><td><strong>{shortMonth(s.month)}</strong></td><td className="n"><Money value={s.card} /></td><td className="n"><Money value={s.mine} /></td><td className="n">{s.card === null ? '–' : signedAmount(s.mine - s.card, unit)}</td></tr>)}</tbody>
      </table></div><p className="field-hint">Fark, karttan geçmeyen gider olabilir: nakit, havale, kira.</p></Card>}
      <div className="actions"><button className="btn btn-danger btn-sm" onClick={() => setOpen('clear')}>Kart hareketlerini sil</button></div>
    </>}
    {open === 'import' && <ImportDialog plannedFrom={today.slice(0, 7)} onClose={() => setOpen(null)} />}
    {open === 'clear' && <Confirm title="Bütün kart hareketleri silinsin mi?" action="Sil" onClose={() => setOpen(null)} onConfirm={async () => { await deleteExpenses(); toast('Kart hareketleri silindi') }}>Bütün cihazlarından silinir. Ay kapanışlarına dokunulmaz.</Confirm>}
  </>
}

async function read(file: File, plannedFrom: string): Promise<ExpensePlan> {
  const now = Date.now(), name = file.name.toLowerCase()
  if (name.endsWith('.json')) return readExpenseJson(await file.text(), now)
  if (!name.endsWith('.xlsx')) return readExpenseCsv(await file.text(), plannedFrom, now)
  const plans = [...(await readXlsx(await file.arrayBuffer())).values()].map(s => readExpenseSheet(s, plannedFrom, now))
  return plans.toSorted((a, b) => b.rows - a.rows)[0] ?? { months: [], rows: 0, errors: ['Dosyada sayfa yok.'] }
}

function ImportDialog({ plannedFrom, onClose }: { plannedFrom: string; onClose: () => void }) {
  const { expenses } = useData()
  const [plan, setPlan] = useState<ExpensePlan | null>(null)
  const { error, busy, run } = useAction()
  const replaced = plan?.months.filter(m => expenses.some(e => e.month === m.month)).length ?? 0
  return <Dialog title="Kart dökümü yükle" onClose={onClose}>
    <p className="muted">Dosyadaki ayların eski dökümü yenisiyle değişir, diğer aylara dokunulmaz.</p>
    <Field label="Excel, CSV ya da JSON dosyası">{id => <input id={id} type="file" className="input" accept=".xlsx,.csv,.json" onChange={e => { const f = e.target.files?.[0]; if (f) run(async () => { setPlan(null); setPlan(await read(f, plannedFrom)) }) }} />}</Field>
    {plan && plan.months.length > 0 && <div className="card card-flat"><strong>{plan.rows} hareket, {plan.months.length} ay</strong><p>{monthName(plan.months[0]!.month)} – {monthName(plan.months.at(-1)!.month)}{replaced > 0 && `. ${replaced} ayın eski dökümü değişecek`}</p></div>}
    {plan && plan.errors.length > 0 && <Notice kind="error"><ul>{plan.errors.slice(0, 6).map(e => <li key={e}>{e}</li>)}{plan.errors.length > 6 && <li>ve {plan.errors.length - 6} sorun daha</li>}</ul></Notice>}
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
      <button className="btn btn-primary" disabled={busy || !plan?.months.length || plan.errors.length > 0} onClick={() => run(async () => { await saveExpenses(plan!.months); toast('Kart hareketleri yüklendi'); onClose() })}>Yükle</button></div>
  </Dialog>
}
