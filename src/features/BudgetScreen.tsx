import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { amount, dateName, monthName, shortMonth, useData } from '../app/data'
import { TimeChart } from '../components/charts'
import { StackChart } from '../components/diagrams'
import { AnalysisHeader } from '../components/PlanForm'
import { Card, Empty, Money, Stat } from '../components/ui'
import { useAction } from '../components/useAction'
import { saveBudget } from '../db/repo'
import { byNewest, elapsed, planParts, runningBalance, type BudgetEntry, type BudgetKind, type BudgetLine } from '../engine/budget'
import { usdTryRates } from '../engine/market'
import { shiftMonth } from '../engine/months'
import { compact, plain } from '../engine/numbers'
import { EntryDialog, ImportBudgetDialog, ItemsDialog, PlanMonthDialog } from './BudgetDialogs'
import { KINDS, starterItems } from './budgetText'
import { TrialCard } from './TrialCard'
import { useBudget } from './useBudget'

const pct = (v: number | null) => v === null ? '–' : '%' + plain(v * 100, 0)
type Open = 'entry' | 'plan' | 'items' | 'import' | BudgetEntry

export default function BudgetScreen() {
  const { budgetItems, budgetEntries, unit, today, view: closings, meta } = useData()
  const { filled, view, linked, convert } = useBudget()
  const now = today.slice(0, 7)
  const [month, setMonth] = useState(() => filled.includes(now) ? now : filled.findLast(m => m <= now) ?? now), [span, setSpan] = useState<'month' | 'year'>('month')
  const [open, setOpen] = useState<Open | null>(null), [limit, setLimit] = useState(30)
  const [stacked, setStacked] = useState<BudgetKind>('expense')
  const totals = useMemo(() => runningBalance(budgetEntries, budgetItems, convert), [budgetEntries, budgetItems, convert])
  const { run } = useAction(), demo = meta.get('demo') === true
  const year = month.slice(0, 4), months = span === 'month' ? [month] : Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
  const title = span === 'month' ? monthName(month) : year, step = span === 'month' ? 1 : 12
  const dialog = open === 'entry' ? <EntryDialog month={month} onClose={() => setOpen(null)} /> : open === 'plan' ? <PlanMonthDialog month={month} onClose={() => setOpen(null)} />
    : open === 'items' ? <ItemsDialog onClose={() => setOpen(null)} /> : open === 'import' ? <ImportBudgetDialog onClose={() => setOpen(null)} /> : open ? <EntryDialog entry={open} month={month} onClose={() => setOpen(null)} /> : null
  const header = <AnalysisHeader title="Bütçe" subtitle="Plan ile gerçekleşen yan yana">{budgetItems.length > 0 && <button className="btn btn-primary btn-sm" onClick={() => setOpen('entry')}><Plus size={16} aria-hidden /> Kayıt ekle</button>}</AnalysisHeader>
  if (!budgetItems.length) return <>{header}<Card><Empty title="Bütçe henüz yok">Excel bütçe dosyanı aç, geçmiş plan ve kayıtların gelsin; ya da hazır kalemlerle başla.
    <div className="controls" style={{ marginTop: 'var(--space-4)', justifyContent: 'center' }}><button className="btn btn-primary btn-sm" disabled={demo} onClick={() => setOpen('import')}>Excel dosyasını aç</button><button className="btn btn-secondary btn-sm" onClick={() => void run(() => saveBudget([], starterItems()))}>Hazır kalemlerle başla</button></div></Empty></Card>{dialog}</>

  const v = view(months), passed = elapsed(months, today)
  const wanted = new Set(months), list = budgetEntries.filter(e => wanted.has(e.month)).toSorted(byNewest)
  const byId = new Map(budgetItems.map(i => [i.id, i])), text = (x: number) => amount(x, unit)
  const contribution = closings.filter(c => wanted.has(c.month)).reduce<number | null>((s, c) => (s ?? 0) + c.contribution - c.withdrawal, null)
  const trail = Array.from({ length: 24 }, (_, i) => shiftMonth(span === 'year' ? year + '-12' : month, i - 23)).filter(m => m >= (filled[0] ?? month) && m <= (filled.at(-1) ?? month)).map(m => ({ month: m, v: view([m]) }))
  // Yıl görünümünde ortalama, kaydı ya da planı olan ve başlamış aylara bölünür.
  const active = months.filter(m => m <= now && filled.includes(m)).length, average = months.flatMap(m => usdTryRates[m]?.average ?? [])
  const kindCard = (kind: BudgetKind) => {
    const lines = v.lines.filter(l => l.item.kind === kind && (l.plan || l.actual))
    return <Card key={kind} title={KINDS[kind]} action={<span className="num"><strong>{text(v.actual[kind])}</strong> <span className="subtle">/ {text(v.plan[kind])}</span></span>}>
      {lines.length ? lines.map(l => <Line key={l.item.id} line={l} text={text} passed={passed} source={span === 'month' ? linked(l.item, month) : null} monthly={span === 'year' && active > 1 ? l.actual / active : null} />) : <p className="muted">{title} için plan ya da kayıt yok.</p>}
      {kind === 'saving' && contribution !== null && <p className="field-hint">Ay kapanışlarında portföye giren net katkı {text(contribution)}. Birikim buraya, katkı ay kapanışına yazılır; toplanmaz.</p>}
    </Card>
  }
  return <>
    {header}
    <div className="controls">
      <div className="row"><button className="icon-btn" aria-label={span === 'month' ? 'Önceki ay' : 'Önceki yıl'} onClick={() => setMonth(shiftMonth(month, -step))}><ChevronLeft /></button>
        <strong style={{ minWidth: 112, textAlign: 'center' }}>{title}</strong><button className="icon-btn" aria-label={span === 'month' ? 'Sonraki ay' : 'Sonraki yıl'} onClick={() => setMonth(shiftMonth(month, step))}><ChevronRight /></button></div>
      <div className="segmented" role="group" aria-label="Dönem"><button aria-pressed={span === 'month'} onClick={() => setSpan('month')}>Ay</button><button aria-pressed={span === 'year'} onClick={() => setSpan('year')}>Yıl</button></div>
      {span === 'month' && <button className="btn btn-sm btn-secondary" onClick={() => setOpen('plan')}>{monthName(month)} planı</button>}
      <button className="btn btn-sm btn-secondary" onClick={() => setOpen('items')}>Kalemler</button>
      <button className="btn btn-sm btn-ghost" disabled={demo} onClick={() => setOpen('import')}>Excel dosyası</button>
    </div>
    <div className="grid grid-tiles">
      <Stat label="Gelir" hint={`Plan ${text(v.plan.income)}`}><Money value={v.actual.income} /></Stat>
      <Stat label="Gider" hint={`Plan ${text(v.plan.expense)}`}><Money value={v.actual.expense} /></Stat>
      <Stat label="Birikim" hint={`Gelirin ${pct(v.savingActual)} kadarı; plan ${pct(v.savingPlan)}`}><Money value={v.actual.saving} /></Stat>
      <Stat label="Elde kalan" hint={`Gelir − gider − birikim${v.unassigned && Math.abs(v.unassigned) >= 1 ? `; planda dağıtılmamış ${text(v.unassigned)}` : ''}`}><Money value={v.left} signed /></Stat>
    </div>
    <p className="muted">{passed > 0 && passed < 1 ? `Dönemin ${pct(passed)} kadarı geçti. ` : ''}{v.notSpent === null ? 'Bu dönemde gelir yazılmamış.' : `Gelirin ${pct(v.notSpent)} kadarı harcanmadı.`}{average.length > 0 && ` Dönemin ortalama kuru ${plain(average.reduce((a, b) => a + b, 0) / average.length, 2)}.`}</p>
    <div className="grid grid-wide">{kindCard('expense')}<div className="stack">{(['income', 'saving'] as const).map(kindCard)}</div></div>
    {trail.length > 1 && <div className="grid grid-wide">
      <Card title="Ay ay gider"><TimeChart kind="line" label="Aylık gider, plan ve gelir" name="Gider" format={compact}
        points={trail.map(t => ({ label: shortMonth(t.month), value: t.v.actual.expense, tip: <><strong>Gider {text(t.v.actual.expense)}</strong>Plan {text(t.v.plan.expense)}<br />Gelir {text(t.v.actual.income)}<br />{monthName(t.month)}</> }))}
        others={[{ name: 'Planlanan gider', values: trail.map(t => t.v.plan.expense || null) }, { name: 'Gelir', values: trail.map(t => t.v.actual.income || null) }]} /></Card>
      <Card title="Ay ay harcanmayan gelir"><TimeChart kind="bars" label="Aylık gelir eksi gider" format={compact}
        points={trail.map(t => { const kept = t.v.actual.income - t.v.actual.expense; return { label: shortMonth(t.month), value: kept, tip: <><strong>{text(kept)}</strong>Birikime ayrılan {text(t.v.actual.saving)}<br />{monthName(t.month)}</> } })} />
        <p className="field-hint">Gelir eksi gider; birikime ayırdığın da içinde.</p></Card>
    </div>}
    {trail.length > 1 && <Card title="Planın ne kadarı gerçekleşti?">
      <div className="controls spaced"><div className="segmented" role="group" aria-label="Grafikteki tür">{(['expense', 'income', 'saving'] as const).map(k => <button key={k} type="button" aria-pressed={stacked === k} onClick={() => setStacked(k)}>{KINDS[k]}</button>)}</div></div>
      <StackChart label={`${KINDS[stacked]}, ay ay plan ve gerçekleşen`} names={['Plan içinde', 'Plandan kalan', 'Planı aşan']} colors={['cat-1', 'border-strong', 'cat-2']} format={compact}
        columns={trail.map(t => { const plan = t.v.plan[stacked], actual = t.v.actual[stacked], parts = planParts(plan, actual)
          return { label: shortMonth(t.month), parts, tip: <><strong>{text(actual)}</strong>Plan {text(plan)}<br />{parts[2] > 0 ? `Aşan ${text(parts[2])}` : `Kalan ${text(parts[1])}`}<br />{monthName(t.month)}</> } })} /></Card>}
    {span === 'month' && <TrialCard planned={view([month], 'TRY').plan.expense} />}
    <Card title={`Kayıtlar, ${title}`}>{budgetEntries.length > 0 && <p className="field-hint">Bu dönemde {plain(list.length)}, toplam {plain(budgetEntries.length)} kayıt; sonuncusu {dateName(budgetEntries.toSorted(byNewest)[0]!.date)}. İlk kayıttan beri gelirden kalan {text(totals.balance)}. Her kaydın altındaki tutar, o kayıttan sonra kalandır.</p>}
      {list.length ? <><div className="list">{list.slice(0, limit).map(e => { const item = byId.get(e.itemId)
      return <button key={e.id} type="button" className="list-row list-row-link entry-row" onClick={() => setOpen(e)}><span className="grow"><strong>{item?.name ?? 'Silinmiş kalem'}</strong><span className="subtle small">{dateName(e.date)}{e.date.slice(0, 7) !== e.month && `, ${monthName(e.month)} bütçesi`}{e.note && ` · ${e.note}`}</span></span>
        <span className="num amount" style={{ textAlign: 'right' }}>{item?.kind === 'income' ? '+' : ''}{text(convert(e.amount, item?.currency ?? 'TRY', e.month))}<span className="subtle small" style={{ display: 'block' }}>Kalan {text(totals.after.get(e.id) ?? 0)}</span></span></button> })}</div>
      {list.length > limit && <button className="btn btn-sm btn-secondary" onClick={() => setLimit(n => n + 60)}>{plain(list.length - limit)} kayıt daha</button>}</> : <p className="muted">Bu dönemde elle yazılmış kayıt yok.</p>}</Card>
    {dialog}
  </>
}

function Line({ line: { item, plan, actual, remaining, share }, text, passed, source, monthly }: { line: BudgetLine; text: (v: number) => string; passed: number; source: 'card' | 'loan' | null; monthly: number | null }) {
  const over = remaining < -0.5, bad = over && item.kind === 'expense'
  const rest = !plan ? 'Planda yok' : item.kind === 'expense' ? over ? `${text(-remaining)} aşıldı` : remaining > 0.5 ? `${text(remaining)} kaldı` : 'Tamam' : over ? `${text(-remaining)} fazla` : remaining > 0.5 ? `${text(remaining)} eksik` : 'Tamam'
  return <div className="budget-line">
    <span><strong>{item.name}</strong>{source && <span className="subtle small">{source === 'card' ? 'Kart ekstresinden' : 'Kredi sayfasından'}</span>}{monthly !== null && <span className="subtle small">Ayda ortalama {text(monthly)}</span>}</span><span className="num amount">{text(actual)} <span className="subtle">/ {text(plan)}</span></span>
    <div className="budget-bar" aria-hidden><i className={bad ? 'over' : ''} style={{ width: `${Math.min(1, Math.max(0, share ?? (actual > 0 ? 1 : 0))) * 100}%` }} />{passed > 0 && passed < 1 && plan > 0 && <b style={{ left: `${passed * 100}%` }} />}</div>
    <span className="subtle small">{share === null ? '' : pct(share)}</span><span className={'small num ' + (bad ? 'down' : 'subtle')}>{rest}</span>
  </div>
}
