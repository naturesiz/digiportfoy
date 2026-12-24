import { useEffect, useRef } from 'react'
import { amount, monthName, useData } from '../app/data'
import { Card } from '../components/ui'
import { BUDGET_KINDS } from '../engine/budget'
import { usdTryRates } from '../engine/market'
import { plain } from '../engine/numbers'
import { KINDS, pct, SHORT, yearMonths } from './budgetText'
import { TrialCard } from './TrialCard'
import { useBudget } from './useBudget'

/** Excel'deki planlama sayfası: yılın on iki ayı yan yana. Aya dokununca planı açılır. */
export function BudgetPlan({ year, onMonth }: { year: string; onMonth: (month: string) => void }) {
  const { unit, today, budgetItems, budgetMonths } = useData(), { view, convert } = useBudget(), wrap = useRef<HTMLDivElement>(null)
  const months = yearMonths(year), now = today.slice(0, 7), text = (x: number) => Math.abs(x) < 0.5 ? '–' : amount(x, unit)
  const views = months.map(m => view([m])), whole = view(months), items = budgetItems.toSorted((a, b) => a.order - b.order), saved = new Map(budgetMonths.map(m => [m.month, m]))
  const rate = (m: string) => usdTryRates[m]?.average ?? null, rates = months.flatMap(m => rate(m) ?? []), average = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null
  const received = months.map((m, i) => { const own = saved.get(m)?.received; return own === undefined ? views[i]!.actual.income : convert(own, 'USD', m) })
  const tax = months.map(m => convert(saved.get(m)?.tax ?? 0, 'USD', m)), sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
  // Dar ekranda bulunulan aydan, o ay yazılmamışsa son yazılan aydan başlar.
  const start = months.findLast((m, i) => m <= now && views[i]!.plan.income + views[i]!.plan.expense > 0)
  useEffect(() => { const box = wrap.current, cell = box?.querySelector<HTMLElement>('th[data-start]'), head = box?.querySelector<HTMLElement>('th'); if (box && cell && head) box.scrollLeft = Math.max(0, cell.offsetLeft - head.offsetWidth) }, [start])
  const row = (name: string, values: string[], total: string, key: string, className = '') => <tr key={key} className={className || undefined}><th scope="row">{name}</th>{values.map((v, i) => <td key={i}>{v}</td>)}<td className="total">{total}</td></tr>
  const free = views.map(v => v.unassigned)
  return <>
    <Card title={`${year} planı`}>
      <p className="muted">Bir ayı yazmak ya da değiştirmek için adına dokun. Yanında ✓ olan ayda gelirin tamamı dağıtılmış.</p>
      <div className="table-wrap plan-wrap" ref={wrap} tabIndex={0} role="group" aria-label={`${year} plan tablosu, yana kayar`}><table className="plan-grid">
        <thead><tr><th scope="col">Kalem</th>{months.map((m, i) => <th key={m} scope="col" aria-current={m === now || undefined} data-start={m === start || undefined}><button type="button" className="link-btn" aria-label={`${monthName(m)} planı`} onClick={() => onMonth(m)}>{SHORT[i]}{views[i]!.plan.income > 0 && Math.abs(free[i]!) < 1 ? ' ✓' : ''}</button></th>)}<th scope="col" className="total">Toplam</th></tr></thead>
        <tbody>{<tr className="sum"><th scope="row">Dağıtılacak</th>{free.map((v, i) => <td key={i} className={Math.abs(v) < 1 ? '' : v < 0 ? 'down' : 'up'}>{text(v)}</td>)}<td className={'total' + (Math.abs(whole.unassigned) < 1 ? '' : whole.unassigned < 0 ? ' down' : ' up')}>{text(whole.unassigned)}</td></tr>}</tbody>
        {BUDGET_KINDS.map(kind => <tbody key={kind}><tr className="group"><th scope="rowgroup">{KINDS[kind]}</th><td colSpan={13} /></tr>
          {items.filter(i => i.kind === kind).map(item => { const of = (v: typeof whole) => v.lines.find(l => l.item.id === item.id)?.plan ?? 0; return row(item.name, views.map(v => text(of(v))), text(of(whole)), item.id) })}
          {row(`${KINDS[kind]} toplamı`, views.map(v => text(v.plan[kind])), text(whole.plan[kind]), 'toplam', 'sum')}
          {kind === 'income' && <>
            {row('Ele geçen gelir', received.map(text), text(sum(received)), 'gelen')}
            {row('Vergi ve kesintiler', tax.map(text), text(sum(tax)), 'vergi')}
            {row('Kesintinin payı', months.map((_, i) => tax[i] ? pct(tax[i] / (tax[i] + received[i]!)) : '–'), sum(tax) ? pct(sum(tax) / (sum(tax) + sum(received))) : '–', 'pay')}
            {row('Dolar kuru, ay ortalaması', months.map(m => { const r = rate(m); return r === null ? '–' : plain(r, 2) }), average === null ? '–' : plain(average, 2), 'kur')}</>}
          {kind === 'expense' && row('Gider ÷ gelir', views.map(v => v.plan.income > 0 ? pct(v.plan.expense / v.plan.income) : '–'), whole.plan.income > 0 ? pct(whole.plan.expense / whole.plan.income) : '–', 'oran')}
          {kind === 'saving' && <>{row('Birikim oranı, plan', views.map(v => pct(v.savingPlan)), pct(whole.savingPlan), 'oran')}{row('Birikim oranı, gerçekleşen', views.map(v => pct(v.savingActual)), pct(whole.savingActual), 'olan')}</>}
        </tbody>)}
      </table></div>
      <p className="field-hint">Dağıtılacak = gelir − gider − birikim; sıfır olduğunda her liranın yeri bellidir. Tutarlar her ayın kendi ortalama kuruyla çevrilir.</p></Card>
    <TrialCard planned={view([year === now.slice(0, 4) ? now : year + '-12'], 'TRY').plan.expense} />
  </>
}
