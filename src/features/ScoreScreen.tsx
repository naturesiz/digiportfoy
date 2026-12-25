import { useState, type ReactNode } from 'react'
import { amount, monthName, shortMonth, useData } from '../app/data'
import { ShareBars, TimeChart } from '../components/charts'
import { AnalysisHeader } from '../components/PlanForm'
import { Card, Empty, Money, Stat } from '../components/ui'
import { cashMonths, cashSummary, expenseGrowth, marginBuckets, moving, TARGETS, type CashSummary } from '../engine/cashflow'
import { compact, plain, share } from '../engine/numbers'
import { monthlyScores, type MonthScore } from '../engine/score'
import { scoreMonths } from '../engine/scoreMap'
import { V6, v6Scores } from '../engine/scoreV6'
import { AxesCard, GrowthCards, MeasureMap, ScoreMap, ScoreScatter } from './ScoreMaps'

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
  const { results, view, unit } = useData()
  const show = (v: number) => amount(v, unit)
  const [range, setRange] = useState('12'), [full, setFull] = useState(false)
  const inUsd = cashMonths(results), cash = cashMonths(view), scores = monthlyScores(results), newScores = v6Scores(results)
  const header = <AnalysisHeader title="Skor" subtitle="Maaş, gider ve yatırım birlikte nasıl gidiyor" />
  if (!cash.length) return <>{header}<Card><Empty title="Skor için maaş ve gider gerekiyor">Ay kapanışında maaş ve gideri yazınca burası dolar.</Empty></Card></>
  const total = cash.map((_, i) => cash.slice(0, i + 1).reduce((s, m) => s + m.cash, 0))
  const score = scores.at(-1)!, v6 = newScores.at(-1), last = cash.at(-1)!
  const years = [...new Set(cash.map(m => m.month.slice(0, 4)))].reverse()
  const shown = range === '12' ? cash.slice(-12) : range === 'all' ? cash : cash.filter(m => m.month.startsWith(range))
  // Oranlar her iki para biriminde aynı kalsın diye dolardan, tutarlar seçilen para biriminden gelir.
  const chosen = shown.length ? shown : cash, months = new Set(chosen.map(m => m.month))
  const summary = cashSummary(inUsd.filter(m => months.has(m.month)), results)!, sums = cashSummary(chosen, view)!
  const growth = expenseGrowth(inUsd), smooth = growth.map((_, i) => { const w = growth.slice(Math.max(0, i - 2), i + 1); return w.length === 3 && w.every(v => v !== null) ? w.reduce<number>((s, v) => s + v!, 0) / 3 : null })
  const trend = inUsd.flatMap((m, i) => smooth[i] === null ? [] : [{ month: m.month, value: smooth[i]! }]), buckets = marginBuckets(inUsd)
  const map = scoreMonths(results, inUsd, scores, newScores)
  const byMonth = new Map(scores.map(s => [s.month, s])), skipped = results.length - cash.length
  return <>
    {header}
    <div className="grid grid-2">
      <ScoreCard title="Mevcut skor" name="Mevcut skor" score={score} list={scores} />
      {v6 ? <ScoreCard title="Yeni skor (v6)" name="Yeni skor" score={v6} list={newScores}>
        <ShareBars full={1} items={PARTS.map(([key, label]) => ({ label, share: v6.parts[key] / (10 * V6[key].weight), text: `${plain(v6.parts[key], 1)} / ${plain(10 * V6[key].weight, 1)}` }))} />
      </ScoreCard> : <Card title="Yeni skor (v6)"><p className="muted">Maaşı ve gideri yazılmış yedi ardışık ay birikince başlar.</p></Card>}
    </div>
    <ScoreMap list={map} cash={cash} />
    <MeasureMap list={map} />
    <AxesCard scores={newScores} />
    <Card title="Hedeflerin neresindesin?" action={<select className="select" style={{ width: 'auto' }} aria-label="Dönem" value={range} onChange={e => setRange(e.target.value)}>
      <option value="12">Son {Math.min(12, cash.length)} ay</option>{years.map(y => <option key={y}>{y}</option>)}<option value="all">Hepsi</option></select>}>
      <div className="table-wrap"><table className="table"><thead><tr><th>Ölçü ve hedefi</th><th className="n">Sen</th></tr></thead>
        <tbody>{GOALS.map(g => { const v = g.value(summary); return <tr key={g.label}><td><strong>{g.label}</strong><small>Hedef {g.target}. {g.hint}</small></td>
          <td className="n">{v === null ? '–' : <><strong>{share(v, g.digits ?? 1)}</strong><br /><span className={'badge ' + (g.ok(v) ? 'badge-success' : 'badge-warning')}>{g.ok(v) ? 'Tamam' : 'Hedefin dışında'}</span></>}</td></tr> })}</tbody></table></div>
      <p className="field-hint">Dönemin toplam tutarlarından hesaplanır.{skipped > 0 && ` Maaşı ya da gideri yazılmamış ${skipped} ay sayılmaz.`}</p>
    </Card>
    <div className="grid grid-3">
      <Stat label="Dönemin maaşı">{show(sums.salary)}</Stat><Stat label="Dönemin gideri">{show(sums.expenses)}</Stat>
      <Stat label="Artan ve yatırımdan gelen" hint="Maaştan artan + yatırım getirisi"><Money value={sums.cash} signed /></Stat>
    </div>
    <Card title="Gider ve maaşın %42’si"><TimeChart kind="line" label="Aylık gider" name="Gider" format={compact}
      others={[{ name: 'Maaşın %42’si', values: cash.map(m => m.salary * TARGETS.expenseShare) }, { name: 'Giderin 6 ay ortalaması', values: cash.map(m => m.average) }]}
      points={cash.map(m => ({ label: shortMonth(m.month), value: m.expenses, tip: <><strong>{show(m.expenses)}</strong>Sınır {show(m.salary * TARGETS.expenseShare)}<br />{monthName(m.month)}</> }))} />
      <p className="field-hint">{cash.filter(m => m.expenses <= m.salary * TARGETS.expenseShare).length} ay sınırın altında, {cash.filter(m => m.expenses > m.salary * TARGETS.expenseShare).length} ay üstünde.</p></Card>
    {trend.length > 1 && <Card title="Gider artışı ve skor">
      <TimeChart kind="bars" label="Giderin aylık artışı, 3 ay ortalaması" format={v => share(v / 100, 0)} height={160} neutral
        points={trend.map(t => ({ label: shortMonth(t.month), value: t.value * 100, tip: <><strong>{share(t.value, 1)}</strong>Skor {plain(byMonth.get(t.month)?.score ?? 0, 1)}<br />{monthName(t.month)}</> }))} />
      <TimeChart kind="line" label="Skor, 3 ay ortalaması" format={v => plain(v, 1)} height={160} range={[0, 10]}
        points={trend.map(t => { const i = scores.findIndex(s => s.month === t.month), w = scores.slice(Math.max(0, i - 2), i + 1), v = w.reduce((s, x) => s + x.score, 0) / Math.max(1, w.length); return { label: shortMonth(t.month), value: v, tip: <><strong>{plain(v, 1)}</strong>{monthName(t.month)}</> } })} />
      <p className="field-hint">Üstte giderin aylık artışı, altta skor; ikisi de son üç ayın ortalaması. Gider artışı dolar bazında.</p></Card>}
    <GrowthCards results={results} cash={inUsd} />
    <ScoreScatter pairs={map.flatMap(m => m.old && m.gain !== null ? [{ month: m.month, score: m.old.score, rate: m.gain }] : [])} />
    <Card title="Net marj aylara nasıl dağılıyor?"><TimeChart kind="bars" neutral label="Net marj dağılımı" format={v => plain(v, 1)} height={180}
      points={buckets.map(b => { const text = b.from === -Infinity ? '−%40 altı' : b.to === Infinity ? '%100 üstü' : `%${plain(b.from * 100, 0)} ile %${plain(b.to * 100, 0)}`; return { label: b.from === -Infinity ? '< −40' : b.to === Infinity ? '100+' : plain(b.from * 100, 0), value: b.count, tip: <><strong>{b.count} ay</strong>{text}</> } })} />
      <p className="field-hint">Yatayda net marj (%), dikeyde ay sayısı. Net marj, maaştan artan ile yatırım getirisinin maaşa oranıdır.</p></Card>
    <Card title="Baştan beri biriken ve harcanan"><TimeChart kind="line" label="Maaştan biriken toplam" name="Maaştan biriken" format={compact}
      others={[{ name: 'Harcanan', values: cash.map(m => m.totalSpent) }, { name: 'Yatırımla birlikte biriken', values: total }]}
      points={cash.map((m, i) => ({ label: shortMonth(m.month), value: m.totalSaved, tip: <><strong>{show(m.totalSaved)}</strong>Harcanan {show(m.totalSpent)}<br />Yatırımla {show(total[i]!)}<br />{monthName(m.month)}</> }))} />
      <p className="field-hint">{monthName(last.month)} sonunda biriken {show(last.totalSaved)}, harcanan {show(last.totalSpent)}.</p></Card>
    <Card title="Ay ay"><div className="table-wrap" tabIndex={0} role="group" aria-label="Aylık nakit tablosu"><table className="table">
      <thead><tr><th>Ay</th><th className="n">Skor</th><th className="n">Maaş</th><th className="n">Gider</th><th className="n">Artan</th><th className="n">Yatırım</th><th className="n">Net</th><th className="n">Tasarruf</th><th>Durum</th></tr></thead>
      <tbody>{cash.toReversed().slice(0, full ? undefined : 12).map(m => <tr key={m.month}><td><strong>{shortMonth(m.month)}</strong></td><td className="n">{plain(byMonth.get(m.month)!.score, 1)}</td><td className="n"><Money value={m.salary} /></td><td className="n"><Money value={m.expenses} /></td>
        <td className="n"><Money value={m.saving} signed /></td><td className="n"><Money value={m.invest} signed /></td><td className="n"><Money value={m.cash} signed /></td><td className="n">{m.savingRate === null ? '–' : share(m.savingRate, 0)}</td><td>{m.status}</td></tr>)}</tbody>
    </table></div>{cash.length > 12 && <button className="btn btn-sm btn-ghost" aria-expanded={full} onClick={() => setFull(!full)}>{full ? 'Son 12 aya dön' : `${cash.length} ayın hepsini göster`}</button>}</Card>
  </>
}
