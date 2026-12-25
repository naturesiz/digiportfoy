import { useMemo, useState } from 'react'
import { amount, monthName, shortMonth, signedAmount, useData } from '../app/data'
import { TimeChart } from '../components/charts'
import { StackChart } from '../components/diagrams'
import { usePeriod } from '../components/period'
import { AnalysisHeader } from '../components/PlanForm'
import { Card, Empty, Field, Money, Notice, NumberInput, Stat } from '../components/ui'
import { cashMonths, moving, resilience, savingChange, savingYears, type CashMonth, type CashStatus } from '../engine/cashflow'
import { usCpi } from '../engine/cpi'
import { trCpi } from '../engine/market'
import { shiftMonth } from '../engine/months'
import { compact, parseInput, plain, points } from '../engine/numbers'
import { WealthFlowCard } from './WealthFlowCard'

const STATES: Record<CashStatus, [string, string, string]> = {
  'İki kaynaklı fazla': ['2', 'state-both', 'Hem maaş hem yatırım arttırdı'], 'Maaş kaynaklı fazla': ['M', 'state-salary', 'Maaştan artan, yatırım kaybını karşıladı'],
  'Yatırım kaynaklı fazla': ['Y', 'state-invest', 'Yatırım kazancı, maaşın açığını kapattı'], 'Açık': ['A', 'state-short', 'Ay ekside kapandı'],
}
const MONTHS = ['O', 'Ş', 'M', 'N', 'M', 'H', 'T', 'A', 'E', 'E', 'K', 'A']
const VIEWS = [['all', 'Hepsi'], ['cash', 'Net etki'], ['saving', 'Maaştan artan'], ['invest', 'Yatırım'], ['expenses', 'Gider']] as const
const inText = (v: number, digits = 0) => (v < 0 ? '−' : '') + '%' + plain(Math.abs(v) * 100, digits)

export default function CashScreen() {
  const { view, unit } = useData()
  const [shown, setShown] = useState<typeof VIEWS[number][0]>('all')
  const cash = useMemo(() => cashMonths(view), [view]), period = usePeriod(cash.map(m => m.month))
  const cpi = unit === 'TRY' ? trCpi : usCpi, saving = savingYears(cash, m => cpi(m)?.value ?? null)
  const savingSpan = usePeriod(saving.map(s => s.month), 'all'), averageSpan = usePeriod(saving.map(s => s.month), 'all')
  const header = <AnalysisHeader title="Nakit akışı" subtitle="Para nereden geliyor, nereye gidiyor" />
  if (!cash.length) return <>{header}<Card><Empty title="Nakit akışı için maaş ve gider gerekiyor">Ay kapanışında maaş ve gideri yazınca burası dolar.</Empty></Card></>
  const show = (v: number) => amount(v, unit), years = [...new Set(cash.map(m => m.month.slice(0, 4)))].reverse()
  const sum = (list: CashMonth[], key: 'salary' | 'expenses' | 'saving' | 'invest' | 'cash') => list.reduce((s, m) => s + m[key], 0)
  const now = saving.at(-1), before = now && saving.find(s => s.month === shiftMonth(now.month, -12))
  const change = now && before ? savingChange(before, now) : null, name = VIEWS.find(v => v[0] === shown)![1], expenses = cash.map(m => m.expenses)
  const tip = (m: CashMonth) => <><strong>{show(m[shown === 'all' ? 'cash' : shown])}</strong>Maaş {show(m.salary)}<br />Gider {show(m.expenses)}<br />Yatırım {show(m.invest)}<br />{monthName(m.month)}</>
  const part = cash.filter(m => period.shows(m.month)), rated = saving.filter(s => savingSpan.shows(s.month)), averages = saving.filter(s => averageSpan.shows(s.month)), top = part.toSorted((a, b) => b.expenses - a.expenses)[0]!
  const states = (Object.keys(STATES) as CashStatus[]).map(s => [s, cash.filter(m => m.status === s).length] as const)
  return <>
    {header}
    <WealthFlowCard />
    <Card title="Ay ay">
      <div className="controls spaced"><div className="segmented" role="group" aria-label="Grafikte gösterilen">{VIEWS.map(([key, label]) => <button key={key} type="button" aria-pressed={shown === key} onClick={() => setShown(key)}>{label}</button>)}</div>
        {period.picker}</div>
      {shown === 'all' ? <>
        <div className="flow-sums"><span>Gider <strong>{show(sum(part, 'expenses'))}</strong></span><span>Yatırım kaybı <strong>{show(part.reduce((s, m) => s - Math.min(0, m.invest), 0))}</strong></span><span>Net etki <strong className={sum(part, 'cash') < 0 ? 'down' : 'up'}>{signedAmount(sum(part, 'cash'), unit)}</strong></span></div>
        <StackChart label="Ay ay maaş, gider, yatırım ve net etki" height={280} format={compact} names={['Maaş', 'Gider', 'Yatırım kazancı', 'Yatırım kaybı']} colors={['cat-1', 'cat-4', 'success', 'danger']} groups={[0, 0, 1, 1]} line={{ name: 'Net etki', values: part.map(m => m.cash) }}
          columns={part.map(m => ({ label: shortMonth(m.month), parts: [m.salary, -m.expenses, Math.max(0, m.invest), Math.min(0, m.invest)], tip: <><strong>Net {signedAmount(m.cash, unit)}</strong>Maaş {show(m.salary)}<br />Gider {show(m.expenses)}<br />Yatırım {signedAmount(m.invest, unit)}<br />{m.salary > 0 && <>Maaşın {inText(m.saving / m.salary)} kadarı arttı<br /></>}{monthName(m.month)}</> }))} />
        <p className="field-hint">Ortalama gider {show(sum(part, 'expenses') / part.length)}, en yükseği {show(top.expenses)} ile {monthName(top.month)}. Çizgi, maaştan artan ile yatırımın toplamıdır.</p></>
      : <TimeChart kind={shown === 'expenses' ? 'line' : 'bars'} label={`Ay ay ${name.toLocaleLowerCase('tr')}`} name="Gider" format={compact}
        others={shown === 'expenses' ? [{ name: '3 ay ortalaması', values: moving(expenses, 3).filter((_, i) => period.shows(cash[i]!.month)) }, { name: '6 ay ortalaması', values: moving(expenses, 6).filter((_, i) => period.shows(cash[i]!.month)) }] : []}
        points={part.map(m => ({ label: shortMonth(m.month), value: m[shown], tip: tip(m) }))} />}
      {shown === 'cash' && <p className="field-hint">Net etki: maaştan artan ve yatırımın kazancı ya da kaybı birlikte.</p>}
    </Card>
    <Card title="İyi ve kötü aylar">
      <div className="table-wrap"><table className="states" aria-label="Ayların durumu"><thead><tr><th />{MONTHS.map((m, i) => <th key={i} scope="col">{m}</th>)}</tr></thead>
        <tbody>{years.map(y => <tr key={y}><th scope="row">{y}</th>{MONTHS.map((_, i) => { const m = cash.find(c => c.month === `${y}-${String(i + 1).padStart(2, '0')}`)
          return <td key={i} className={m && STATES[m.status][1]} title={m && `${monthName(m.month)}: ${m.status}, ${show(m.cash)}`}>{m && STATES[m.status][0]}</td> })}</tr>)}</tbody></table></div>
      <div className="list state-list">{states.map(([s, count]) => <div key={s} className="list-row"><span className={'state-key ' + STATES[s][1]}>{STATES[s][0]}</span><span className="grow"><strong>{s}</strong><span className="subtle small">{STATES[s][2]}</span></span><span className="num">{count} ay</span></div>)}</div>
    </Card>
    <Card title="Tasarruf oranın neden değişti?">{now ? <>
      {savingSpan.picker && <div className="controls spaced">{savingSpan.picker}</div>}
      <TimeChart kind="line" label="Son 12 ayın tasarruf oranı, %" name="Maaşın ne kadarı arttı" format={v => plain(v, 0)} others={[{ name: 'Artan, giderin ne kadarı', values: rated.map(s => s.cover * 100) }]}
        points={rated.map(s => ({ label: shortMonth(s.month), value: s.rate * 100, tip: <><strong>{inText(s.rate, 1)}</strong>Giderin {inText(s.cover, 1)} kadarı<br />{monthName(s.month)} sonunda, 12 ay</> }))} />
      {change && before && <div className="table-wrap"><table className="table"><tbody>
        <tr><td><strong>Bir yılda değişim</strong><small>{inText(before.rate, 1)} iken {inText(now.rate, 1)} oldu</small></td><td className="n"><span className={change.total < 0 ? 'down' : 'up'}>{points(change.total)}</span></td></tr>
        <tr><td><strong>Maaştan gelen</strong><small>12 aylık maaş {show(before.salaryTotal)} iken {show(now.salaryTotal)}</small></td><td className="n"><span className={change.salary < 0 ? 'down' : 'up'}>{points(change.salary)}</span></td></tr>
        <tr><td><strong>Giderden gelen</strong><small>12 aylık gider {show(before.expenseTotal)} iken {show(now.expenseTotal)}</small></td><td className="n"><span className={change.expense < 0 ? 'down' : 'up'}>{points(change.expense)}</span></td></tr>
      </tbody></table></div>}
      {!change && <p className="field-hint">Bir yıl önceyle karşılaştırma için 24 ay gerekiyor.</p>}
    </> : <p className="muted">Maaşı ve gideri yazılmış arka arkaya 12 ay birikince başlar.</p>}</Card>
    {saving.length > 1 && <Card title="Aylık ortalama gider, 12 ay">
      {averageSpan.picker && <div className="controls spaced">{averageSpan.picker}</div>}
      <TimeChart kind="line" label="12 ayın aylık ortalama gideri" name="O günün parasıyla" format={compact} others={[{ name: 'Son ayın parasıyla', values: averages.map(s => s.real) }]}
        points={averages.map(s => ({ label: shortMonth(s.month), value: s.expense, tip: <><strong>{show(s.expense)}</strong>{s.real !== null && <>Son ayın parasıyla {show(s.real)}<br /></>}{monthName(s.month)}</> }))} />
      <p className="field-hint">Kesikli çizgi {unit === 'TRY' ? 'Türkiye' : 'ABD'} enflasyonunu düşer: o yükseliyorsa gerçekten daha çok harcıyorsun.</p></Card>}
    <Endurance portfolio={view.at(-1)!.close} cash={cash.slice(-12)} />
    <Card title="Yıl yıl"><div className="table-wrap" tabIndex={0} role="group" aria-label="Yıllık nakit tablosu"><table className="table">
      <thead><tr><th>Yıl</th><th className="n">Maaş</th><th className="n">Gider</th><th className="n">Artan</th><th className="n">Yatırım</th><th className="n">Net</th><th className="n">Tasarruf</th></tr></thead>
      <tbody>{years.map(y => { const list = cash.filter(m => m.month.startsWith(y)), salary = sum(list, 'salary'); return <tr key={y}><td><strong>{y}</strong>{list.length < 12 && <small>{list.length} ay</small>}</td><td className="n"><Money value={salary} /></td><td className="n"><Money value={sum(list, 'expenses')} /></td>
        <td className="n"><Money value={sum(list, 'saving')} signed /></td><td className="n"><Money value={sum(list, 'invest')} signed /></td><td className="n"><Money value={sum(list, 'cash')} signed /></td><td className="n">{salary > 0 ? inText(sum(list, 'saving') / salary) : '–'}</td></tr> })}</tbody>
    </table></div></Card>
  </>
}

/** Maaş kesilirse ve piyasa düşerse ne olur. Girişler yalnız denemedir, kaydedilmez. */
function Endurance({ portfolio, cash }: { portfolio: number; cash: CashMonth[] }) {
  const { unit, today } = useData()
  const [text, setText] = useState({ without: '6', shock: '20', extra: '0', years: '2' })
  const read = (key: keyof typeof text, max: number) => { const n = parseInput(text[key]); return n === null || n < 0 || n > max ? null : n }
  const without = read('without', 120), shock = read('shock', 100), extra = read('extra', 1e9), years = read('years', 10)
  const show = (v: number) => amount(v, unit), salary = cash.reduce((s, m) => s + m.salary, 0) / cash.length, expenses = cash.reduce((s, m) => s + m.expenses, 0) / cash.length
  const input = (key: keyof typeof text, label: string) => <Field label={label}>{id => <NumberInput id={id} value={text[key]} onChange={v => setText(t => ({ ...t, [key]: v }))} />}</Field>
  const ok = without !== null && shock !== null && extra !== null && years !== null && years >= 0.5
  const runs = ok ? resilience({ portfolio, salary, expenses, months: Math.round(years * 12), without, shock: shock / 100, extra }) : []
  const month = (i: number) => shiftMonth(today.slice(0, 7), i), worst = runs[3]
  return <Card title="Maaşın kesilirse para ne kadar yeter?">
    <div className="grid grid-2"><Stat label="Portföyün karşıladığı gider" hint={`Aylık ortalama gider ${show(expenses)}; maaş hiç gelmezse, portföy ne artar ne azalırsa`}>{expenses > 0 ? `${plain(portfolio / expenses, 0)} ay` : '–'}</Stat>
      <Stat label="Aylık ortalama maaş" hint={`Son ${cash.length} ay`}>{show(salary)}</Stat></div>
    <div className="form-grid spaced">{input('without', 'Maaşsız geçen ay')}{input('shock', 'Piyasadaki düşüş, %')}{input('extra', `Aya eklenen gider, ${unit === 'TRY' ? '₺' : '$'}`)}{input('years', 'Kaç yıl ileriye')}</div>
    {!ok && <Notice kind="error">Bir değer okunamadı. Düşüş 0 ile 100, süre yarım yıl ile 10 yıl arasında olmalı.</Notice>}
    {worst && <>
      <TimeChart kind="line" label="Kötü durumda kalan para" name={worst.label} format={compact} others={runs.slice(0, 3).map(r => ({ name: r.label, values: r.balances }))}
        points={worst.balances.map((v, i) => ({ label: shortMonth(month(i)), value: v, tip: <><strong>{show(v)}</strong>{runs.slice(0, 3).map(r => <span key={r.label}>{r.label} {show(r.balances[i]!)}<br /></span>)}{monthName(month(i))}</> }))} />
      <div className="table-wrap"><table className="table"><tbody>{runs.map(r => <tr key={r.label}><td><strong>{r.label}</strong><small>{r.emptyAt === null ? `${plain(years!, 1)} yıl sonunda kalan` : `Para ${monthName(month(r.emptyAt))} ayında bitiyor`}</small></td>
        <td className="n">{r.emptyAt === null ? show(r.balances.at(-1)!) : <span className="badge badge-danger">Yetmiyor</span>}</td></tr>)}</tbody></table></div>
      <p className="field-hint">Düşüş ilk ay bir kez olur. Yatırım getirisi, maaş artışı ve enflasyon sayılmaz. Burada yazdıkların yalnız denemedir, kaydedilmez.</p></>}
  </Card>
}
