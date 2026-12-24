import { useState, type ReactNode } from 'react'
import { monthName, shortMonth, useData } from '../app/data'
import { ShareBars, TimeChart } from '../components/charts'
import { AnalysisHeader } from '../components/PlanForm'
import { Card, Empty, Money, Stat } from '../components/ui'
import { cashMonths, cashSummary, moving, TARGETS, type CashSummary } from '../engine/cashflow'
import { compact, plain, usd } from '../engine/numbers'
import { monthlyScores, type MonthScore } from '../engine/score'
import { V6, v6Scores } from '../engine/scoreV6'

const PARTS = [['saving', 'Birikim'], ['invest', 'Yatırım'], ['expense', 'Gider artışı']] as const

function ScoreCard({ title, name, score, list, children }: { title: string; name: string; score: MonthScore; list: MonthScore[]; children?: ReactNode }) {
  const values = list.map(s => s.score)
  return <Card title={title}>
    <div className="row wrap" style={{ marginBottom: 'var(--space-4)' }}><span className="stat">{plain(score.score, 2)}</span><span className="grow">{score.label}
      <span className="subtle" style={{ display: 'block' }}>{monthName(score.month)}</span></span></div>
    <TimeChart kind="line" label={name} name="Ayın skoru" format={v => plain(v, 1)} height={200} range={[0, 10]}
      others={[{ name: '3 ay ortalaması', values: moving(values, 3) }, { name: '6 ay ortalaması', values: moving(values, 6) }]}
      points={list.map(s => ({ label: shortMonth(s.month), value: s.score, tip: <><strong>{plain(s.score, 2)}</strong>{s.label}<br />{monthName(s.month)}</> }))} />
    {children}
  </Card>
}

const GOALS: Array<{ label: string; hint: string; value: (s: CashSummary) => number | null; target: string; ok: (v: number) => boolean; digits?: number }> = [
  { label: 'Toplam tasarruf', hint: '(Maaştan artan + yatırım getirisi) ÷ (maaş + yatırım getirisi)', value: s => s.totalRate, target: 'en az %45', ok: v => v >= TARGETS.totalSaving },
  { label: 'Maaştan tasarruf', hint: '(Maaş − gider) ÷ maaş', value: s => s.savingRate, target: 'en az %30', ok: v => v >= TARGETS.saving },
  { label: 'Net marj', hint: '(Maaştan artan + yatırım getirisi) ÷ maaş', value: s => s.margin, target: 'en az %50', ok: v => v >= TARGETS.margin },
  { label: 'Paranın büyümesi', hint: 'Aylık yatırım getirisi, katkılar hariç', value: s => s.growth, target: 'ayda en az %1', ok: v => v >= TARGETS.growth, digits: 2 },
  { label: 'Portföyün büyümesi', hint: 'Aylık, katkılar dahil', value: s => s.portfolio, target: 'ayda en az %2', ok: v => v >= TARGETS.portfolio, digits: 2 },
  { label: 'Gider artışı', hint: 'Altı aylık ortalama giderin aylık artışı', value: s => s.expenseGrowth, target: 'ayda en çok %0,25', ok: v => v <= TARGETS.expenseGrowth, digits: 2 },
]

export default function ScoreScreen() {
  const { results } = useData()
  const [range, setRange] = useState('12')
  const cash = cashMonths(results), scores = monthlyScores(results), newScores = v6Scores(results)
  const header = <AnalysisHeader title="Skor" subtitle="Maaş, gider ve yatırım birlikte nasıl gidiyor" />
  if (!cash.length) return <>{header}<Card><Empty title="Skor için maaş ve gider gerekiyor">Ay kapanışında maaş ve gideri yazınca burası dolar.</Empty></Card></>
  const score = scores.at(-1)!, v6 = newScores.at(-1), last = cash.at(-1)!
  const years = [...new Set(cash.map(m => m.month.slice(0, 4)))].reverse()
  const shown = range === '12' ? cash.slice(-12) : range === 'all' ? cash : cash.filter(m => m.month.startsWith(range))
  const summary = cashSummary(shown.length ? shown : cash, results)!
  const byMonth = new Map(scores.map(s => [s.month, s])), skipped = results.length - cash.length
  return <>
    {header}
    <div className="grid grid-2">
      <ScoreCard title="Mevcut skor" name="Mevcut skor" score={score} list={scores} />
      {v6 ? <ScoreCard title="Yeni skor (v6)" name="Yeni skor" score={v6} list={newScores}>
        <ShareBars full={1} items={PARTS.map(([key, label]) => ({ label, share: v6.parts[key] / (10 * V6[key].weight), text: `${plain(v6.parts[key], 1)} / ${plain(10 * V6[key].weight, 1)}` }))} />
      </ScoreCard> : <Card title="Yeni skor (v6)"><p className="muted">Maaşı ve gideri yazılmış yedi ardışık ay birikince başlar.</p></Card>}
    </div>
    <Card title="Hedeflerin neresindesin?" action={<select className="select" style={{ width: 'auto' }} aria-label="Dönem" value={range} onChange={e => setRange(e.target.value)}>
      <option value="12">Son {Math.min(12, cash.length)} ay</option>{years.map(y => <option key={y}>{y}</option>)}<option value="all">Hepsi</option></select>}>
      <div className="table-wrap"><table className="table"><thead><tr><th>Ölçü ve hedefi</th><th className="n">Sen</th></tr></thead>
        <tbody>{GOALS.map(g => { const v = g.value(summary); return <tr key={g.label}><td><strong>{g.label}</strong><small>Hedef {g.target}. {g.hint}</small></td>
          <td className="n">{v === null ? '–' : <><strong>{plain(v * 100, g.digits ?? 1)}%</strong><br /><span className={'badge ' + (g.ok(v) ? 'badge-success' : 'badge-warning')}>{g.ok(v) ? 'Tamam' : 'Hedefin dışında'}</span></>}</td></tr> })}</tbody></table></div>
      <p className="field-hint">Dönemin toplam tutarlarından hesaplanır.{skipped > 0 && ` Maaşı ya da gideri yazılmamış ${skipped} ay sayılmaz.`}</p>
    </Card>
    <div className="grid grid-3">
      <Stat label="Dönemin maaşı">{usd(summary.salary)}</Stat><Stat label="Dönemin gideri">{usd(summary.expenses)}</Stat>
      <Stat label="Artan ve yatırımdan gelen" hint="Maaştan artan + yatırım getirisi"><Money value={summary.cash} signed /></Stat>
    </div>
    <Card title="Gider ve maaşın %42’si"><TimeChart kind="line" label="Aylık gider" name="Gider" format={compact}
      others={[{ name: 'Maaşın %42’si', values: cash.map(m => m.salary * TARGETS.expenseShare) }, { name: 'Giderin 6 ay ortalaması', values: cash.map(m => m.average) }]}
      points={cash.map(m => ({ label: shortMonth(m.month), value: m.expenses, tip: <><strong>{usd(m.expenses)}</strong>Sınır {usd(m.salary * TARGETS.expenseShare)}<br />{monthName(m.month)}</> }))} />
      <p className="field-hint">{cash.filter(m => m.expenses <= m.salary * TARGETS.expenseShare).length} ay sınırın altında, {cash.filter(m => m.expenses > m.salary * TARGETS.expenseShare).length} ay üstünde.</p></Card>
    <Card title="Baştan beri biriken ve harcanan"><TimeChart kind="line" label="Maaştan biriken toplam" name="Maaştan biriken" format={compact}
      others={[{ name: 'Harcanan', values: cash.map(m => m.totalSpent) }]}
      points={cash.map(m => ({ label: shortMonth(m.month), value: m.totalSaved, tip: <><strong>{usd(m.totalSaved)}</strong>Harcanan {usd(m.totalSpent)}<br />{monthName(m.month)}</> }))} />
      <p className="field-hint">{monthName(last.month)} sonunda biriken {usd(last.totalSaved)}, harcanan {usd(last.totalSpent)}.</p></Card>
    <Card title="Ay ay"><div className="table-wrap" tabIndex={0} role="group" aria-label="Aylık nakit tablosu"><table className="table">
      <thead><tr><th>Ay</th><th className="n">Skor</th><th className="n">Maaş</th><th className="n">Gider</th><th className="n">Artan</th><th className="n">Yatırım</th><th className="n">Net</th><th className="n">Tasarruf</th><th>Durum</th></tr></thead>
      <tbody>{cash.toReversed().map(m => <tr key={m.month}><td><strong>{shortMonth(m.month)}</strong></td><td className="n">{plain(byMonth.get(m.month)!.score, 1)}</td><td className="n"><Money value={m.salary} /></td><td className="n"><Money value={m.expenses} /></td>
        <td className="n"><Money value={m.saving} signed /></td><td className="n"><Money value={m.invest} signed /></td><td className="n"><Money value={m.cash} signed /></td><td className="n">{m.savingRate === null ? '–' : plain(m.savingRate * 100, 0) + '%'}</td><td>{m.status}</td></tr>)}</tbody>
    </table></div></Card>
  </>
}
