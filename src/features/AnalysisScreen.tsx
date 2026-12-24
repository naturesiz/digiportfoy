import type { ReactNode } from 'react'
import { monthName, shortMonth, useData } from '../app/data'
import { ShareBars, TimeChart } from '../components/charts'
import { Card, Empty, Money, PageHeader, Rate, Stat } from '../components/ui'
import { classResults, tlShare, yearly } from '../engine/months'
import { monthlyScores, type MonthScore } from '../engine/score'
import { V6, v6Scores } from '../engine/scoreV6'
import { rollingYear } from '../engine/performance'
import { ReturnsCard } from './ReturnsCard'
import { percent, plain, signedUsd, usd } from '../engine/numbers'
import { computePositions } from '../engine/positions'

const PARTS = [['saving', 'Birikim'], ['invest', 'Yatırım'], ['expense', 'Gider artışı']] as const

function ScoreCard({ title, name, score, list, children }: { title: string; name: string; score: MonthScore; list: MonthScore[]; children?: ReactNode }) {
  return <Card title={title}>
    <div className="row wrap" style={{ marginBottom: 'var(--space-4)' }}><span className="stat">{plain(score.score, 2)}</span><span className="grow">{score.label}
      <span className="subtle" style={{ display: 'block' }}>{monthName(score.month)}{score.average !== null && `, son üç ay ortalaması ${plain(score.average, 2)}`}</span></span></div>
    <TimeChart kind="line" label={name} format={v => plain(v, 1)} height={180} range={[0, 10]} points={list.map(s => ({ label: shortMonth(s.month), value: s.score, tip: <><strong>{plain(s.score, 2)}</strong>{s.label}<br />{monthName(s.month)}</> }))} />
    {children}
  </Card>
}

export default function AnalysisScreen() {
  const { results, transactions, assets, accounts } = useData()
  const rated = results.filter(r => r.rate !== null)
  const positions = computePositions(transactions, assets).filter(p => p.quantity > 0 && p.value !== null)
  const value = positions.reduce((s, p) => s + p.value!, 0)
  const byClass = new Map<string, number>()
  for (const p of positions) byClass.set(p.asset.assetClass, (byClass.get(p.asset.assetClass) ?? 0) + p.value!)
  const classes = [...byClass].map(([label, total]) => {
    return { label, share: value ? total / value : 0, text: `${plain(value ? total / value * 100 : 0, 1)}% · ${usd(total)}` }
  }).sort((a, b) => b.share - a.share)
  const income = results.slice(-12).filter(r => r.record.salary !== null && r.record.expenses !== null)
  const salary = income.reduce((s, r) => s + r.record.salary!, 0), expenses = income.reduce((s, r) => s + r.record.expenses!, 0)
  if (!rated.length && !classes.length) return <><PageHeader title="Analiz" /><Card><Empty title="Analiz için kayıt gerekiyor">Bir ay kapatınca ya da ürün alışı yazınca burası dolar.</Empty></Card></>
  const scores = monthlyScores(results), score = scores.at(-1)
  const newScores = v6Scores(results), v6 = newScores.at(-1), rolling = rollingYear(results)
  const groups = classResults(results, accounts), last = results.at(-1), tl = last ? tlShare(last, accounts) : null
  const best = rated.toSorted((a, b) => b.rate! - a.rate!)
  return <>
    <PageHeader title="Analiz" subtitle="Getiriler dolar bazında, katkılar hariç" />
    {rated.length > 0 && <>
      <ReturnsCard results={results} />
      <div className="grid grid-3">
        <Stat label="En iyi ay" hint={monthName(best[0]!.month)}><Rate value={best[0]!.rate} /></Stat>
        <Stat label="En kötü ay" hint={monthName(best.at(-1)!.month)}><Rate value={best.at(-1)!.rate} /></Stat>
        <Stat label="En derin düşüş" hint="Aylık kapanışlara göre, zirveden"><Rate value={Math.min(...results.map(r => r.drawdown))} /></Stat>
      </div>
      <Card title="Aylık getiri, %"><TimeChart kind="bars" label="Aylık getiri oranı" format={v => plain(v, 1)}
        points={rated.map(r => ({ label: shortMonth(r.month), value: r.rate! * 100, tip: <><strong>{percent(r.rate)}</strong>{signedUsd(r.result)}<br />{monthName(r.month)}</> }))} /></Card>
      {rolling.length > 1 && <Card title="Geriye dönük 12 ayın getirisi, %"><TimeChart kind="line" label="Her ayın sonunda son 12 ayın getirisi" format={v => plain(v, 1)}
        points={rolling.map(r => ({ label: shortMonth(r.month), value: r.total * 100, tip: <><strong>{percent(r.total)}</strong>{monthName(r.month)} sonunda, önceki 12 ay</> }))} /></Card>}
      <Card title="Yıllar"><div className="table-wrap"><table className="table">
        <thead><tr><th>Yıl</th><th className="n">Açılış</th><th className="n">Net katkı</th><th className="n">Yatırım getirisi</th><th className="n">Oran</th><th className="n">Kapanış</th></tr></thead>
        <tbody>{yearly(results).toReversed().map(y => <tr key={y.year}><td><strong>{y.year}</strong>{y.months < 12 && <small>{y.months} ay</small>}</td><td className="n"><Money value={y.open} /></td><td className="n"><Money value={y.net} /></td>
          <td className="n"><Money value={y.result} signed /></td><td className="n"><Rate value={y.rate} /></td><td className="n"><Money value={y.close} /></td></tr>)}</tbody>
      </table></div></Card>
    </>}
    {score && <div className="grid grid-2">
      <ScoreCard title="Mevcut skor" name="Mevcut skor" score={score} list={scores} />
      {v6 ? <ScoreCard title="Yeni skor (v6)" name="Yeni skor" score={v6} list={newScores}>
        <ShareBars full={1} items={PARTS.map(([key, label]) => ({ label, share: v6.parts[key] / (10 * V6[key].weight), text: `${plain(v6.parts[key], 1)} / ${plain(10 * V6[key].weight, 1)}` }))} />
      </ScoreCard> : <Card title="Yeni skor (v6)"><p className="muted">Maaşı ve gideri yazılmış yedi ardışık ay birikince başlar.</p></Card>}
    </div>}
    {last && groups.length > 0 && <Card title={`Varlık sınıfları, ${monthName(last.month)}`}><div className="table-wrap"><table className="table">
      <thead><tr><th>Sınıf</th><th className="n">Değer</th><th className="n">Pay</th><th className="n">Bu ay</th><th className="n">Yıl başından beri</th></tr></thead>
      <tbody>{groups.map(g => <tr key={g.assetClass}><td><strong>{g.assetClass}</strong>{g.share === null && <small>Toplama girmez</small>}</td><td className="n"><Money value={g.close} /></td><td className="n">{g.share === null ? '–' : plain(g.share * 100, 1) + '%'}</td>
        <td className="n"><Money value={g.month} signed /></td><td className="n"><Money value={g.year} signed /></td></tr>)}</tbody>
    </table></div><p className="field-hint">{tl === null ? 'TL payını görmek için Ayarlar’da her hesabın TL payını yaz.' : `Portföyün %${plain(tl * 100, 1)} kadarı TL’ye bağlı.`}</p></Card>}
    {classes.length > 0 && <Card title="Eldeki ürünlerin dağılımı"><ShareBars items={classes} /></Card>}
    {income.length > 0 && <Card title={`Gelir ve gider, son ${income.length} ay`}><div className="grid grid-3">
      <Stat label="Maaş">{usd(salary)}</Stat><Stat label="Gider">{usd(expenses)}</Stat>
      <Stat label="Tasarruf oranı" hint="(Maaş − gider) ÷ maaş">{salary > 0 ? plain((salary - expenses) / salary * 100, 1) + '%' : '–'}</Stat></div></Card>}
  </>
}
