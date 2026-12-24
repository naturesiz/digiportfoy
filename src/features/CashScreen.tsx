import { useMemo, useState } from 'react'
import { amount, monthName, shortMonth, useData } from '../app/data'
import { TimeChart } from '../components/charts'
import { FlowChart } from '../components/diagrams'
import { AnalysisHeader } from '../components/PlanForm'
import { Card, Empty, Field, Money, Notice, NumberInput, Rate, Stat } from '../components/ui'
import { cashMonths, moneyFlow, moving, resilience, savingChange, savingYears, type CashMonth, type CashStatus } from '../engine/cashflow'
import { usCpi } from '../engine/cpi'
import { trCpi } from '../engine/market'
import { shiftMonth } from '../engine/months'
import { compact, parseInput, plain } from '../engine/numbers'

const STATES: Record<CashStatus, [string, string, string]> = {
  'İki kaynaklı fazla': ['2', 'state-both', 'Hem maaş hem yatırım arttırdı'], 'Maaş kaynaklı fazla': ['M', 'state-salary', 'Maaştan artan, yatırım kaybını karşıladı'],
  'Yatırım kaynaklı fazla': ['Y', 'state-invest', 'Yatırım kazancı, maaşın açığını kapattı'], 'Açık': ['A', 'state-short', 'Ay ekside kapandı'],
}
const MONTHS = ['O', 'Ş', 'M', 'N', 'M', 'H', 'T', 'A', 'E', 'E', 'K', 'A']
const VIEWS = [['cash', 'Net etki'], ['saving', 'Maaştan artan'], ['invest', 'Yatırım'], ['expenses', 'Gider']] as const
const inText = (v: number, digits = 0) => (v < 0 ? '−' : '') + '%' + plain(Math.abs(v) * 100, digits)

export default function CashScreen() {
  const { view, unit } = useData()
  const [range, setRange] = useState('12')
  const [shown, setShown] = useState<typeof VIEWS[number][0]>('cash')
  const cash = useMemo(() => cashMonths(view), [view])
  const header = <AnalysisHeader title="Nakit akışı" subtitle="Para nereden geliyor, nereye gidiyor" />
  if (!cash.length) return <>{header}<Card><Empty title="Nakit akışı için maaş ve gider gerekiyor">Ay kapanışında maaş ve gideri yazınca burası dolar.</Empty></Card></>
  const show = (v: number) => amount(v, unit), years = [...new Set(cash.map(m => m.month.slice(0, 4)))].reverse()
  const inRange = range === '12' ? cash.slice(-12) : range === 'all' ? cash : cash.filter(m => m.month.startsWith(range)), chosen = inRange.length ? inRange : cash
  const flow = moneyFlow(chosen), sum = (list: CashMonth[], key: 'salary' | 'expenses' | 'saving' | 'invest' | 'cash') => list.reduce((s, m) => s + m[key], 0)
  const cpi = unit === 'TRY' ? trCpi : usCpi, saving = savingYears(cash, m => cpi(m)?.value ?? null), now = saving.at(-1), before = now && saving.find(s => s.month === shiftMonth(now.month, -12))
  const change = now && before ? savingChange(before, now) : null, name = VIEWS.find(v => v[0] === shown)![1], expenses = cash.map(m => m.expenses)
  const tip = (m: CashMonth) => <><strong>{show(m[shown])}</strong>Maaş {show(m.salary)}<br />Gider {show(m.expenses)}<br />Yatırım {show(m.invest)}<br />{monthName(m.month)}</>
  const states = (Object.keys(STATES) as CashStatus[]).map(s => [s, cash.filter(m => m.status === s).length] as const)
  return <>
    {header}
    <Card title="Para nereden geldi, nereye gitti?" action={<select className="select" style={{ width: 'auto' }} aria-label="Dönem" value={range} onChange={e => setRange(e.target.value)}>
      <option value="12">Son {Math.min(12, cash.length)} ay</option>{years.map(y => <option key={y}>{y}</option>)}<option value="all">Hepsi</option></select>}>
      <FlowChart {...flow} label="Dönemin para akışı" format={show} />
      <p className="field-hint">{monthName(chosen[0]!.month)} ile {monthName(chosen.at(-1)!.month)} arası, {chosen.length} ay. Bir tarafta {show(flow.total)} geldi, aynı tutar öbür tarafta dağıldı.</p>
    </Card>
    <Card title="Ay ay">
      <div className="controls spaced"><div className="segmented" role="group" aria-label="Grafikte gösterilen">{VIEWS.map(([key, label]) => <button key={key} type="button" aria-pressed={shown === key} onClick={() => setShown(key)}>{label}</button>)}</div></div>
      <TimeChart kind={shown === 'expenses' ? 'line' : 'bars'} label={`Ay ay ${name.toLocaleLowerCase('tr')}`} name="Gider" format={compact}
        others={shown === 'expenses' ? [{ name: '3 ay ortalaması', values: moving(expenses, 3) }, { name: '6 ay ortalaması', values: moving(expenses, 6) }] : []}
        points={cash.map(m => ({ label: shortMonth(m.month), value: m[shown], tip: tip(m) }))} />
      {shown === 'cash' && <p className="field-hint">Net etki: maaştan artan ve yatırımın kazancı ya da kaybı birlikte.</p>}
    </Card>
    <Card title="İyi ve kötü aylar">
      <div className="table-wrap"><table className="states" aria-label="Ayların durumu"><thead><tr><th />{MONTHS.map((m, i) => <th key={i} scope="col">{m}</th>)}</tr></thead>
        <tbody>{years.map(y => <tr key={y}><th scope="row">{y}</th>{MONTHS.map((_, i) => { const m = cash.find(c => c.month === `${y}-${String(i + 1).padStart(2, '0')}`)
          return <td key={i} className={m && STATES[m.status][1]} title={m && `${monthName(m.month)}: ${m.status}, ${show(m.cash)}`}>{m && STATES[m.status][0]}</td> })}</tr>)}</tbody></table></div>
      <div className="list state-list">{states.map(([s, count]) => <div key={s} className="list-row"><span className={'state-key ' + STATES[s][1]}>{STATES[s][0]}</span><span className="grow"><strong>{s}</strong><span className="subtle small">{STATES[s][2]}</span></span><span className="num">{count} ay</span></div>)}</div>
    </Card>
    <Card title="Tasarruf oranın neden değişti?">{now ? <>
      <TimeChart kind="line" label="Son 12 ayın tasarruf oranı, %" name="Maaşın ne kadarı arttı" format={v => plain(v, 0)} others={[{ name: 'Artan, giderin ne kadarı', values: saving.map(s => s.cover * 100) }]}
        points={saving.map(s => ({ label: shortMonth(s.month), value: s.rate * 100, tip: <><strong>{inText(s.rate, 1)}</strong>Giderin {inText(s.cover, 1)} kadarı<br />{monthName(s.month)} sonunda, 12 ay</> }))} />
      {change && before && <div className="table-wrap"><table className="table"><tbody>
        <tr><td><strong>Bir yılda değişim</strong><small>{inText(before.rate, 1)} iken {inText(now.rate, 1)} oldu; yüzde puan</small></td><td className="n"><Rate value={change.total} /></td></tr>
        <tr><td><strong>Maaştan gelen</strong><small>12 aylık maaş {show(before.salaryTotal)} iken {show(now.salaryTotal)}</small></td><td className="n"><Rate value={change.salary} /></td></tr>
        <tr><td><strong>Giderden gelen</strong><small>12 aylık gider {show(before.expenseTotal)} iken {show(now.expenseTotal)}</small></td><td className="n"><Rate value={change.expense} /></td></tr>
      </tbody></table></div>}
      {!change && <p className="field-hint">Bir yıl önceyle karşılaştırma için 24 ay gerekiyor.</p>}
    </> : <p className="muted">Maaşı ve gideri yazılmış arka arkaya 12 ay birikince başlar.</p>}</Card>
    {saving.length > 1 && <Card title="Aylık ortalama gider, 12 ay">
      <TimeChart kind="line" label="12 ayın aylık ortalama gideri" name="O günün parasıyla" format={compact} others={[{ name: 'Son ayın parasıyla', values: saving.map(s => s.real) }]}
        points={saving.map(s => ({ label: shortMonth(s.month), value: s.expense, tip: <><strong>{show(s.expense)}</strong>{s.real !== null && <>Son ayın parasıyla {show(s.real)}<br /></>}{monthName(s.month)}</> }))} />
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
