import { useMemo, useState } from 'react'
import { amount, monthName, shortMonth, useData } from '../app/data'
import { TimeChart } from '../components/charts'
import { PieChart, StackChart } from '../components/diagrams'
import { usePeriod } from '../components/period'
import { Card, Money, Stat } from '../components/ui'
import { BUDGET_KINDS, elapsed, planParts, slices, type BudgetKind, type BudgetLine } from '../engine/budget'
import { usdTryRates } from '../engine/market'
import { compact, plain } from '../engine/numbers'
import { KINDS, pct, yearMonths } from './budgetText'
import { useBudget } from './useBudget'

const PIES: Record<BudgetKind, string> = { income: 'Gelir nereden geldi?', expense: 'Gider nereye gitti?', saving: 'Birikim nereye ayrıldı?' }

/** Excel'deki özet sayfası: dört kutu, analiz tablosu, üç pasta, ay ay bütçe. `month` boşsa bütün yıl. */
export function BudgetSummary({ year, month }: { year: string; month: string | null }) {
  const { unit, today, view: closings } = useData(), { filled, view, linked } = useBudget()
  const [shown, setShown] = useState<ReadonlySet<BudgetKind | 'plan'>>(new Set(['income', 'expense', 'saving', 'plan']))
  const months = month ? [month] : yearMonths(year), title = month ? monthName(month) : year, now = today.slice(0, 7), text = (x: number) => amount(x, unit)
  const v = view(months), passed = elapsed(months, today), last = filled.findLast(m => m.startsWith(year) && view([m]).actual.income + view([m]).actual.expense > 0)
  const wanted = new Set(months), rates = months.flatMap(m => usdTryRates[m]?.average ?? [])
  const contribution = closings.filter(c => wanted.has(c.month)).reduce<number | null>((s, c) => (s ?? 0) + c.contribution - c.withdrawal, null)
  const active = months.filter(m => m <= now && m <= (last ?? now) && filled.includes(m)).length
  const all = yearMonths(year).map(m => ({ month: m, v: view([m]) }))
  const recorded = useMemo(() => filled.map(m => ({ month: m, v: view([m]) })).filter(t => t.v.actual.income + t.v.actual.expense > 0), [filled, view])
  const flow = usePeriod(recorded.map(t => t.month)), kept = usePeriod(recorded.map(t => t.month))
  const trail = recorded.filter(t => flow.shows(t.month)), left = recorded.filter(t => kept.shows(t.month))
  // Kayıtlar yılın ortasında bitiyorsa, o güne kadarki plan ayrıca yazar.
  const soFar = !month && last && last < year + '-12' ? view(months.filter(m => m <= last)) : null
  const toggle = (key: BudgetKind | 'plan') => setShown(old => { const next = new Set(old); if (!next.delete(key)) next.add(key); return next })
  return <>
    <div className="grid grid-tiles">
      <Stat label="Dönemin geçen kısmı" hint={last ? `Kayıtlar ${monthName(last)} ayına kadar` : 'Bu yıl kayıt yok'}>{pct(passed)}</Stat>
      <Stat label="Dönem bakiyesi" hint={v.left < -0.5 ? 'Gider ve birikimin toplamı geliri bu kadar aşıyor' : 'Gelir − gider − birikim'}><Money value={v.left} signed /></Stat>
      <Stat label="Birikim oranı" hint={v.savingPlan === null ? 'Birikim ÷ gelir' : `Gelirinin bu kadarını biriktiriyorsun; plan ${pct(v.savingPlan)}`}>{pct(v.savingActual)}</Stat>
      <Stat label="Ortalama dolar kuru" hint={rates.length ? `${title}, TCMB` : 'Bu dönemin kuru yayınlanmadı'}>{rates.length ? plain(rates.reduce((a, b) => a + b, 0) / rates.length, 2) : '–'}</Stat>
    </div>

    <Card title={`Analiz: ${title}`}><div className="table-wrap"><table className="table stack-rows budget-table" aria-label="Bütçe analizi">
      <thead><tr><th>Kalem</th><th className="n">Gerçekleşen</th><th className="n">Bütçe</th><th>Tamamlanan</th><th className="n">Kalan</th><th className="n">Aşan</th></tr></thead>
      {BUDGET_KINDS.map(kind => <Group key={kind} kind={kind} lines={v.lines.filter(l => l.item.kind === kind && (l.plan || l.actual)).toSorted((a, b) => b.actual - a.actual || b.plan - a.plan)} plan={v.plan[kind]} actual={v.actual[kind]} text={text}
        note={l => [month && linked(l.item, month) ? linked(l.item, month) === 'card' ? 'Kart ekstresinden' : 'Kredi sayfasından' : '', !month && active > 1 && l.actual ? `Ayda ortalama ${text(l.actual / active)}` : ''].filter(Boolean).join(', ')} />)}
    </table></div>
      <p className="field-hint">Her türde büyükten küçüğe. Kalan, bütçeden harcanmamış; aşan, bütçenin üstüne çıkan tutardır.{soFar && soFar.plan.income + soFar.plan.expense + soFar.plan.saving > 0 && ` Bütçe bütün yılındır, kayıtlar ${monthName(last!)} ayında bitiyor. O aya kadarki bütçe: gelir ${text(soFar.plan.income)}, gider ${text(soFar.plan.expense)}, birikim ${text(soFar.plan.saving)}.`}{v.notSpent !== null && ` Gelirin ${pct(v.notSpent)} kadarı harcanmadı.`}{contribution !== null && ` Aynı dönemde ay kapanışlarında portföye giren net katkı ${text(contribution)}.`}</p></Card>

    <div className="grid grid-3">{BUDGET_KINDS.map(kind => { const parts = slices(v.lines, kind)
      return <Card key={kind} title={PIES[kind]}>{parts.length ? <PieChart label={PIES[kind]} slices={parts} format={text} total={text(parts.reduce((s, p) => s + p.value, 0))} /> : <p className="muted">{title} için {KINDS[kind].toLocaleLowerCase('tr-TR')} kaydı yok.</p>}</Card> })}</div>

    <Card title={`Ay ay gerçekleşen ve bütçe: ${year}`}>
      <div className="controls spaced checks" role="group" aria-label="Grafikte göster">{([...BUDGET_KINDS, 'plan'] as const).map(k => <label className="row" key={k}><input type="checkbox" checked={shown.has(k)} onChange={() => toggle(k)} />{k === 'plan' ? 'Kalan bütçe' : KINDS[k]}</label>)}</div>
      {BUDGET_KINDS.filter(k => shown.has(k)).map(kind => <section key={kind}><h3 className="heat-year">{KINDS[kind]}</h3>
        <StackChart label={`${KINDS[kind]}, ay ay plan ve gerçekleşen`} height={170} names={['Bütçe içinde', 'Kalan', 'Aşan']} colors={['cat-1', 'border-strong', 'cat-2']} format={compact}
          columns={all.map(t => { const plan = t.v.plan[kind], actual = t.v.actual[kind], [inside, rest, over] = planParts(plan, actual)
            return { label: shortMonth(t.month), parts: [inside, shown.has('plan') ? rest : 0, over], tip: <><strong>{text(actual)}</strong>Bütçe {text(plan)}<br />{over > 0 ? `Aşan ${text(over)}` : `Kalan ${text(rest)}`}<br />{monthName(t.month)}</> } })} /></section>)}
    </Card>

    {recorded.length > 1 && <div className="grid grid-wide">
      <Card title="Gelir ve gider, ay ay">{flow.picker && <div className="controls spaced">{flow.picker}</div>}<TimeChart kind="line" label="Aylık gider, plan ve gelir" name="Gider" format={compact}
        points={trail.map(t => ({ label: shortMonth(t.month), value: t.v.actual.expense, tip: <><strong>Gider {text(t.v.actual.expense)}</strong>Plan {text(t.v.plan.expense)}<br />Gelir {text(t.v.actual.income)}<br />{monthName(t.month)}</> }))}
        others={[{ name: 'Planlanan gider', values: trail.map(t => t.v.plan.expense || null) }, { name: 'Gelir', values: trail.map(t => t.v.actual.income || null) }]} /></Card>
      <Card title="Harcanmayan gelir, ay ay">{kept.picker && <div className="controls spaced">{kept.picker}</div>}<TimeChart kind="bars" label="Aylık gelir eksi gider" format={compact}
        points={left.map(t => { const rest = t.v.actual.income - t.v.actual.expense; return { label: shortMonth(t.month), value: rest, tip: <><strong>{text(rest)}</strong>Birikime ayrılan {text(t.v.actual.saving)}<br />{monthName(t.month)}</> } })} />
        <p className="field-hint">Gelir eksi gider; birikime ayırdığın da içinde.</p></Card>
    </div>}
  </>
}

function Group({ kind, lines, plan, actual, text, note }: { kind: BudgetKind; lines: BudgetLine[]; plan: number; actual: number; text: (v: number) => string; note: (l: BudgetLine) => string }) {
  const row = (name: string, plan: number, actual: number, key: string, small = '', total = false) => {
    const over = actual - plan > 0.5 ? actual - plan : 0, rest = plan - actual > 0.5 ? plan - actual : 0, share = plan > 0 ? actual / plan : null
    return <tr key={key} className={total ? 'sum' : undefined}><td className="head"><strong>{name}</strong>{small && <small>{small}</small>}</td>
      <td className="n" data-label="Gerçekleşen">{text(actual)}</td><td className="n" data-label="Bütçe">{text(plan)}</td>
      <td data-label="Tamamlanan" className="share"><span className="budget-bar" aria-hidden><i className={over && kind === 'expense' ? 'over' : ''} style={{ width: `${Math.min(1, Math.max(0, share ?? (actual > 0 ? 1 : 0))) * 100}%` }} /></span><span className="num">{share === null ? 'Bütçe yok' : pct(share)}</span></td>
      <td className={'n' + (rest ? '' : ' blank')} data-label="Kalan">{rest ? text(rest) : '–'}</td><td className={'n' + (over ? kind === 'expense' ? ' down' : ' up' : ' blank')} data-label="Aşan">{over ? text(over) : '–'}</td></tr>
  }
  return <tbody><tr className="group"><th colSpan={6} scope="rowgroup">{KINDS[kind]}</th></tr>
    {lines.length ? <>{lines.map(l => row(l.item.name, l.plan, l.actual, l.item.id, note(l)))}{row(`${KINDS[kind]} toplamı`, plan, actual, 'toplam', '', true)}</> : <tr><td className="head muted" colSpan={6}>Bütçe ya da kayıt yok.</td></tr>}</tbody>
}
