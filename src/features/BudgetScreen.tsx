import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useData } from '../app/data'
import { AnalysisHeader } from '../components/PlanForm'
import { Card, Empty } from '../components/ui'
import { useAction } from '../components/useAction'
import { saveBudget } from '../db/repo'
import type { BudgetEntry } from '../engine/budget'
import { EntryDialog, ImportBudgetDialog, ItemsDialog, PlanMonthDialog } from './BudgetDialogs'
import { BudgetLedger } from './BudgetLedger'
import { BudgetPlan } from './BudgetPlan'
import { BudgetSummary } from './BudgetSummary'
import { LONG, starterItems } from './budgetText'
import { useBudget } from './useBudget'

const PAGES = [['summary', 'Özet'], ['plan', 'Planlama'], ['ledger', 'Kayıtlar']] as const
type Page = (typeof PAGES)[number][0]
type Open = { kind: 'entry'; entry?: BudgetEntry } | { kind: 'plan'; month: string } | { kind: 'items' } | { kind: 'import' }

/** Excel bütçesinin üç sayfası: özet, planlama ve kayıtlar. Yıl ve dönem üçünde ortaktır. */
export default function BudgetScreen() {
  const { budgetItems, today, meta } = useData(), { filled } = useBudget(), now = today.slice(0, 7)
  const [page, setPage] = useState<Page>('summary'), [open, setOpen] = useState<Open | null>(null)
  const [year, setYear] = useState(() => (filled.includes(now) ? now : filled.findLast(m => m <= now) ?? now).slice(0, 4)), [period, setPeriod] = useState('')
  const { run } = useAction(), demo = meta.get('demo') === true, close = () => setOpen(null)
  const month = period ? `${year}-${period}` : null
  // Yeni kayıt seçili aya, yoksa yılın son yazılmış ayına açılır.
  const target = month ?? (year === now.slice(0, 4) ? now : filled.findLast(m => m.startsWith(year)) ?? year + '-01')
  const dialog = open?.kind === 'entry' ? <EntryDialog entry={open.entry} month={target} onClose={close} /> : open?.kind === 'plan' ? <PlanMonthDialog month={open.month} onClose={close} />
    : open?.kind === 'items' ? <ItemsDialog onClose={close} /> : open?.kind === 'import' ? <ImportBudgetDialog onClose={close} /> : null
  const header = <AnalysisHeader title="Bütçe" subtitle="Plan ile gerçekleşen yan yana">{budgetItems.length > 0 && <button className="btn btn-primary btn-sm" onClick={() => setOpen({ kind: 'entry' })}><Plus size={16} aria-hidden /> Kayıt ekle</button>}</AnalysisHeader>
  if (!budgetItems.length) return <>{header}<Card><Empty title="Bütçe henüz yok">Excel bütçe dosyanı aç, geçmiş plan ve kayıtların gelsin; ya da hazır kalemlerle başla.
    <div className="controls" style={{ marginTop: 'var(--space-4)', justifyContent: 'center' }}><button className="btn btn-primary btn-sm" disabled={demo} onClick={() => setOpen({ kind: 'import' })}>Excel dosyasını aç</button><button className="btn btn-secondary btn-sm" onClick={() => void run(() => saveBudget([], starterItems()))}>Hazır kalemlerle başla</button></div></Empty></Card>{dialog}</>
  return <>
    {header}
    <div className="controls">
      <div className="segmented" role="group" aria-label="Bütçe sayfası">{PAGES.map(([key, label]) => <button key={key} type="button" aria-pressed={page === key} onClick={() => setPage(key)}>{label}</button>)}</div>
      <div className="row"><button className="icon-btn" aria-label="Önceki yıl" onClick={() => setYear(y => String(Number(y) - 1))}><ChevronLeft /></button><strong className="num">{year}</strong>
        <button className="icon-btn" aria-label="Sonraki yıl" onClick={() => setYear(y => String(Number(y) + 1))}><ChevronRight /></button></div>
      {page !== 'plan' && <select className="select" style={{ width: 'auto' }} aria-label="Dönem" value={period} onChange={e => setPeriod(e.target.value)}><option value="">Tüm yıl</option>{LONG.map((name, i) => <option key={name} value={String(i + 1).padStart(2, '0')}>{name}</option>)}</select>}
      {page === 'plan' && <><button className="btn btn-sm btn-secondary" onClick={() => setOpen({ kind: 'items' })}>Kalemler</button><button className="btn btn-sm btn-ghost" disabled={demo} onClick={() => setOpen({ kind: 'import' })}>Excel dosyası</button></>}
    </div>
    {page === 'summary' ? <BudgetSummary year={year} month={month} /> : page === 'plan' ? <BudgetPlan year={year} onMonth={m => setOpen({ kind: 'plan', month: m })} /> : <BudgetLedger key={year + period} year={year} month={month} onOpen={entry => setOpen({ kind: 'entry', entry })} />}
    {dialog}
  </>
}
