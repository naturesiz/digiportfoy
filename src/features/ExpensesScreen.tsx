import { useState } from 'react'
import { monthName, shortMonth, useData } from '../app/data'
import { toast } from '../app/toast'
import { ShareBars, TimeChart } from '../components/charts'
import { AnalysisHeader } from '../components/PlanForm'
import { Card, Confirm, Dialog, Empty, Field, Money, Notice, Stat } from '../components/ui'
import { useAction } from '../components/useAction'
import { deleteExpenses, saveExpenses } from '../db/repo'
import { expenseMonths, expensesBy, hasSpending, readExpenseCsv, readExpenseJson, readExpenseSheet, type ExpensePlan } from '../engine/expenses'
import { usdTryRates } from '../engine/market'
import { compact, plain, signedUsd, usd } from '../engine/numbers'
import { readXlsx } from '../engine/xlsx'

const GROUPS = [['category', 'Kategori'], ['holder', 'Kart sahibi'], ['card', 'Kart']] as const
const lira = (v: number) => plain(v, 0) + ' ₺'

export default function ExpensesScreen() {
  const { expenses, results, meta, today } = useData()
  const [open, setOpen] = useState<'import' | 'clear' | null>(null)
  const [picked, setPicked] = useState('12')
  const [group, setGroup] = useState<'category' | 'holder' | 'card'>('category')
  const real = expenses.filter(hasSpending).toSorted((a, b) => a.month < b.month ? -1 : 1), summary = expenseMonths(expenses, usdTryRates, results)
  const spent = summary.filter(s => real.some(m => m.month === s.month)), planned = summary.filter(s => s.planned > 0 && s.month >= today.slice(0, 7))
  const shown = picked === '12' ? real.slice(-12) : real.filter(m => m.month === picked)
  const groups = expensesBy(shown, group, usdTryRates), total = groups.reduce((s, g) => s + g.tl, 0)
  const rows = shown.flatMap(m => m.rows.filter(r => r.kind === 'spend')).toSorted((a, b) => b.amount - a.amount).slice(0, 15)
  const last = spent.at(-1), twelve = spent.slice(-12), known = twelve.filter(s => s.usd !== null)
  const demo = meta.get('demo') === true
  return <>
    <AnalysisHeader title="Harcama" subtitle="Kart hareketlerinden, para nereye gidiyor"><button className="btn btn-primary btn-sm" disabled={demo} onClick={() => setOpen('import')}>Döküm yükle</button></AnalysisHeader>
    {!last ? <Card><Empty title="Kart hareketi yok">Excel ya da CSV dökümünü yükle. Tarih, Açıklama, Tutar (TL) ve Dönem sütunları gerekiyor.</Empty></Card> : <>
      <div className="grid grid-3">
        <Stat label={monthName(last.month)} hint={last.usd === null ? 'O ayın kuru henüz yok' : usd(last.usd)}>{lira(last.tl)}</Stat>
        <Stat label={`Aylık ortalama, son ${twelve.length} ay`} hint={known.length ? usd(known.reduce((s, m) => s + m.usd!, 0) / known.length) : undefined}>{lira(twelve.reduce((s, m) => s + m.tl, 0) / twelve.length)}</Stat>
        <Stat label="Sıradaki taksitler" hint={planned.length ? `${monthName(planned[0]!.month)} – ${monthName(planned.at(-1)!.month)}` : 'Kayıtlı taksit yok'}>{lira(planned.reduce((s, m) => s + m.planned, 0))}</Stat>
      </div>
      <Card title="Ay ay harcama, ₺"><TimeChart kind="line" label="Aylık kart harcaması" format={compact}
        points={spent.map(s => ({ label: shortMonth(s.month), value: s.tl, tip: <><strong>{lira(s.tl)}</strong>{s.usd !== null && <>{usd(s.usd)}<br /></>}{monthName(s.month)}</> }))} />
        <p className="field-hint">İadeler düşülmüştür. Kart borcu ödemesi ve gelecek taksitler sayılmaz.</p></Card>
      <Card title="Nereye gitti?" action={<select className="select" style={{ width: 'auto' }} aria-label="Dönem" value={picked} onChange={e => setPicked(e.target.value)}>
        <option value="12">Son {Math.min(12, real.length)} ay</option>{real.toReversed().map(m => <option key={m.month} value={m.month}>{monthName(m.month)}</option>)}</select>}>
        <div className="segmented" role="group" aria-label="Gruplama" style={{ marginBottom: 'var(--space-3)' }}>{GROUPS.map(([k, label]) => <button key={k} aria-pressed={group === k} onClick={() => setGroup(k)}>{label}</button>)}</div>
        <ShareBars items={groups.map(g => ({ label: g.label, share: Math.max(0, total ? g.tl / total : 0), text: `${plain(total ? g.tl / total * 100 : 0, 1)}% · ${lira(g.tl)}` }))} />
      </Card>
      <Card title="En büyük harcamalar"><div className="table-wrap"><table className="table"><tbody>{rows.map((r, i) => <tr key={i}><td><strong>{r.text}</strong><small>{[r.date, r.category, r.installment && `${r.installment} taksit`].filter(Boolean).join(' · ')}</small></td><td className="n">{lira(r.amount)}</td></tr>)}</tbody></table></div></Card>
      {spent.some(s => s.recorded !== null) && <Card title="Ay kapanışındaki giderle karşılaştırma"><div className="table-wrap"><table className="table">
        <thead><tr><th>Ay</th><th className="n">Karttan</th><th className="n">Kapanışta yazdığın</th><th className="n">Fark</th></tr></thead>
        <tbody>{spent.filter(s => s.recorded !== null).slice(-12).reverse().map(s => <tr key={s.month}><td><strong>{shortMonth(s.month)}</strong></td><td className="n"><Money value={s.usd} /></td><td className="n"><Money value={s.recorded} /></td><td className="n">{s.usd === null ? '–' : signedUsd(s.recorded! - s.usd)}</td></tr>)}</tbody>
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
