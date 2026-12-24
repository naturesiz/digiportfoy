import { useState } from 'react'
import { amount, monthName, shortMonth, signedAmount, useData, useShow } from '../app/data'
import { ShareBars, TimeChart } from '../components/charts'
import { AnalysisHeader, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Empty, Money, Rate, Stat } from '../components/ui'
import { savePlan } from '../db/repo'
import { usCpi } from '../engine/cpi'
import { goalProgress } from '../engine/goal'
import { nasdaqChange, trCpi } from '../engine/market'
import { classResults, shiftMonth, tlShare, yearly } from '../engine/months'
import { versusMarket, yearPeriods } from '../engine/periods'
import { rollingXirr } from '../engine/history'
import { rollingYear } from '../engine/performance'
import { ReturnsCard } from './ReturnsCard'
import { compact, percent, plain } from '../engine/numbers'
import { computePositions } from '../engine/positions'

const GOAL: ReadonlyArray<Spec<'yearReturn' | 'monthlySaving'>> = [
  { key: 'yearReturn', label: 'Yıllık getiri hedefi, %', kind: 'rate' },
  { key: 'monthlySaving', label: 'Aylık birikim hedefi, $', kind: 'number' },
]

export default function AnalysisScreen() {
  const { results: inUsd, view: results, transactions, assets, accounts, plans, unit, usdTry, lira } = useData()
  const { show, convert } = useShow()
  const cpi = unit === 'TRY' ? trCpi : usCpi, place = unit === 'TRY' ? 'Türkiye' : 'ABD'
  const [editing, setEditing] = useState(false)
  const [month, setMonth] = useState<string | null>(null)
  const [stock, setStock] = useState<string | null>(null)
  const rated = results.filter(r => r.rate !== null)
  const positions = computePositions(transactions, assets, unit, undefined, usdTry).filter(p => p.quantity > 0 && p.value !== null)
  const value = positions.reduce((s, p) => s + p.value!, 0)
  const byClass = new Map<string, number>()
  for (const p of positions) byClass.set(p.asset.assetClass, (byClass.get(p.asset.assetClass) ?? 0) + p.value!)
  const classes = [...byClass].map(([label, total]) => {
    return { label, share: value ? total / value : 0, text: `${plain(value ? total / value * 100 : 0, 1)}% · ${amount(total, unit)}` }
  }).sort((a, b) => b.share - a.share)
  if (!rated.length && !classes.length) return <><AnalysisHeader title="Analiz" /><Card><Empty title="Analiz için kayıt gerekiyor">Bir ay kapatınca ya da ürün alışı yazınca burası dolar.</Empty></Card></>
  const rolling = rollingYear(results), money = rollingXirr(results), end = results.findIndex(r => r.month === month)
  const seen = end < 0 ? results : results.slice(0, end + 1), last = seen.at(-1)
  const groups = classResults(seen, accounts), tl = last ? tlShare(last, accounts) : null
  const goalPlan = plans.find(p => p.id === 'goal'), goal = goalPlan ? goalProgress(inUsd, goalPlan) : null
  const inflation = (m: string) => { const now = cpi(m), before = cpi(shiftMonth(m, -1)); return now && before ? now.value / before.value - 1 : null }
  // TL seçiliyken Nasdaq'ın getirisine doların o ayki artışı da eklenir.
  const nasdaq = (m: string) => { const change = nasdaqChange(m); if (unit === 'USD' || change === null) return change; const now = lira?.end(m), before = lira?.end(shiftMonth(m, -1)); return now && before ? (1 + change) * now / before - 1 : null }
  const versus = versusMarket(results, nasdaq, inflation), known = versus.findLast(v => v.market !== null)
  const picked = classes.some(c => c.label === stock) ? stock! : classes[0]?.label
  const inClass = positions.filter(p => p.asset.assetClass === picked).toSorted((a, b) => b.value! - a.value!), classTotal = picked ? byClass.get(picked)! : 0
  const best = rated.toSorted((a, b) => b.rate! - a.rate!)
  return <>
    <AnalysisHeader title="Analiz" subtitle={`Getiriler ${unit === 'TRY' ? 'TL' : 'dolar'} bazında, katkılar hariç`} />
    {rated.length > 0 && <>
      <ReturnsCard results={results} cpi={cpi} place={place} />
      <Card title="Hedefin neresindesin?" action={<button className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>{goalPlan ? 'Hedefi değiştir' : 'Hedef yaz'}</button>}>
        {goal ? <>
          <div className="table-wrap"><table className="table"><tbody>
            <tr><td><strong>{goal.year} getirisi</strong><small>Yılın hedefi {show(goal.target)}; bugüne düşen {show(goal.due)}</small></td><td className="n"><Money value={convert(goal.earned)} signed /></td></tr>
            <tr><td><strong>Yıl sonu portföyü</strong><small>Hedef {show(goal.yearEnd)}</small></td><td className="n">{goal.missing > 0 ? `${show(goal.missing)} kaldı` : 'Ulaştın'}</td></tr>
            <tr><td><strong>Baştan beri plana göre</strong><small>Bugün planda {show(goal.path.at(-1)!)} olmalıydı</small></td><td className="n">{goal.lead === 0 ? 'Planda' : <span className={goal.lead > 0 ? 'up' : 'down'}>{Math.abs(goal.lead)} ay {goal.lead > 0 ? 'önde' : 'geride'}</span>}</td></tr>
          </tbody></table></div>
          {unit === 'TRY' && <p className="field-hint">Hedefini dolarla yazdın; getiri de dolarla ölçülür, sonra son kapanışın kuruyla TL’ye çevrilir.</p>}
          <TimeChart kind="line" label="Portföy ve plan" name="Portföy" format={compact} others={[{ name: 'Plan', values: goal.path.map((v, i) => convert(v, lira?.end(results[i]!.month))) }]}
            points={results.map((r, i) => ({ label: shortMonth(r.month), value: r.close, tip: <><strong>{amount(r.close, unit)}</strong>Plan {show(goal.path[i]!, lira?.end(r.month))}<br />{monthName(r.month)}</> }))} />
        </> : <p className="muted">Yıllık getiri ve aylık birikim hedefini yaz; portföyünün planın önünde mi gerisinde mi olduğu burada çıksın.</p>}
      </Card>
      {versus.length > 1 && <Card title="Nasdaq ve enflasyonla karşılaştırma">
        <TimeChart kind="line" label={`Portföy, Nasdaq ve ${place} enflasyonu; başlangıç 100`} name="Portföy" format={v => plain(v, 0)}
          others={[{ name: 'Nasdaq', values: versus.map(v => v.market) }, { name: `${place} enflasyonu`, values: versus.map(v => v.prices) }]}
          points={versus.map(v => ({ label: shortMonth(v.month), value: v.own, tip: <><strong>{plain(v.own, 1)}</strong>Nasdaq {v.market === null ? '–' : plain(v.market, 1)}<br />Enflasyon {v.prices === null ? '–' : plain(v.prices, 1)}<br />{monthName(v.month)}</> }))} />
        <p className="field-hint">Başlangıçta üçü de 100. Katkılar sayılmaz.{known && ` ${monthName(known.month)} sonunda 100 ${unit === 'TRY' ? 'lira' : 'dolar'} portföyünde ${plain(known.own, 0)}, Nasdaq’ta ${plain(known.market!, 0)} ${unit === 'TRY' ? 'lira' : 'dolar'} olurdu.`}</p>
      </Card>}
      <div className="grid grid-3">
        <Stat label="En iyi ay" hint={monthName(best[0]!.month)}><Rate value={best[0]!.rate} /></Stat>
        <Stat label="En kötü ay" hint={monthName(best.at(-1)!.month)}><Rate value={best.at(-1)!.rate} /></Stat>
        <Stat label="En derin düşüş" hint="Aylık kapanışlara göre, zirveden"><Rate value={Math.min(...results.map(r => r.drawdown))} /></Stat>
      </div>
      <Card title="Aylık getiri, %"><TimeChart kind="bars" label="Aylık getiri oranı" format={v => plain(v, 1)}
        points={rated.map(r => ({ label: shortMonth(r.month), value: r.rate! * 100, tip: <><strong>{percent(r.rate)}</strong>{signedAmount(r.result, unit)}<br />{monthName(r.month)}</> }))} /></Card>
      {rolling.length > 1 && <Card title="Geriye dönük 12 ayın getirisi, %"><TimeChart kind="line" label="Her ayın sonunda son 12 ayın getirisi" name="Katkılar hariç" format={v => plain(v, 1)}
        others={[{ name: 'Paranın getirisi (XIRR)', values: rolling.map(r => { const v = money.get(r.month) ?? null; return v === null ? null : v * 100 }) }]}
        points={rolling.map(r => ({ label: shortMonth(r.month), value: r.total * 100, tip: <><strong>{percent(r.total)}</strong>XIRR {money.get(r.month) == null ? '–' : percent(money.get(r.month)!)}<br />{monthName(r.month)} sonunda, önceki 12 ay</> }))} />
        <p className="field-hint">Kesikli çizgi paranın ne zaman girdiğini de sayar. Üstteyse parayı iyi zamanlarda eklemişsin.</p></Card>}
      <Card title="Dönemler"><div className="table-wrap" tabIndex={0} role="group" aria-label="Çeyrek ve yarıyıl getirileri"><table className="table">
        <thead><tr><th>Yıl</th>{['1. çeyrek', '2. çeyrek', '3. çeyrek', '4. çeyrek', 'İlk yarı', 'İkinci yarı', 'Yıl'].map(n => <th key={n} className="n">{n}</th>)}</tr></thead>
        <tbody>{yearPeriods(results).toReversed().map(y => <tr key={y.year}><td><strong>{y.year}</strong></td>{[...y.quarters, ...y.halves, y.total].map((p, i) => <td key={i} className="n">{p ? <><Rate value={p.rate} /><small>{signedAmount(p.result, unit)}</small></> : '–'}</td>)}</tr>)}</tbody>
      </table></div><p className="field-hint">Aylar toplanmaz, birbirinin üstüne işletilir. Bitmemiş dönem bugüne kadardır.</p></Card>
      <Card title="Yıllar"><div className="table-wrap"><table className="table">
        <thead><tr><th>Yıl</th><th className="n">Açılış</th><th className="n">Net katkı</th><th className="n">Yatırım getirisi</th><th className="n">Oran</th><th className="n">Kapanış</th></tr></thead>
        <tbody>{yearly(results).toReversed().map(y => <tr key={y.year}><td><strong>{y.year}</strong>{y.months < 12 && <small>{y.months} ay</small>}</td><td className="n"><Money value={y.open} /></td><td className="n"><Money value={y.net} /></td>
          <td className="n"><Money value={y.result} signed /></td><td className="n"><Rate value={y.rate} /></td><td className="n"><Money value={y.close} /></td></tr>)}</tbody>
      </table></div></Card>
    </>}
    {last && groups.length > 0 && <Card title="Varlık sınıfları" action={<select className="select" style={{ width: 'auto' }} aria-label="Ay" value={last.month} onChange={e => setMonth(e.target.value)}>{results.toReversed().map(r => <option key={r.month} value={r.month}>{monthName(r.month)}</option>)}</select>}><div className="table-wrap"><table className="table">
      <thead><tr><th>Sınıf</th><th className="n">Değer</th><th className="n">Pay</th><th className="n">Bu ay</th><th className="n">Yıl başından beri</th><th className="n">Oran</th></tr></thead>
      <tbody>{groups.map(g => <tr key={g.assetClass}><td><strong>{g.assetClass}</strong>{g.share === null && <small>Toplama girmez</small>}</td><td className="n"><Money value={g.close} /></td><td className="n">{g.share === null ? '–' : plain(g.share * 100, 1) + '%'}</td>
        <td className="n"><Money value={g.month} signed /></td><td className="n"><Money value={g.year} signed /></td><td className="n"><Rate value={g.yearRate} /></td></tr>)}</tbody>
    </table></div><p className="field-hint">{tl === null ? 'TL payını görmek için Ayarlar’da her hesabın TL payını yaz.' : `Portföyün %${plain(tl * 100, 1)} kadarı TL’ye bağlı.`}</p></Card>}
    {classes.length > 0 && <Card title="Eldeki ürünlerin dağılımı"><ShareBars items={classes} /></Card>}
    {picked && inClass.length > 0 && <Card title="Sınıfın içindeki ürünler" action={<select className="select" style={{ width: 'auto' }} aria-label="Sınıf" value={picked} onChange={e => setStock(e.target.value)}>{classes.map(c => <option key={c.label}>{c.label}</option>)}</select>}>
      <ShareBars items={inClass.map(p => ({ label: p.asset.ticker, share: classTotal ? p.value! / classTotal : 0, text: `${plain(classTotal ? p.value! / classTotal * 100 : 0, 1)}% · ${amount(p.value!, unit)}` }))} /></Card>}
    {editing && <PlanDialog title="Hedef" specs={GOAL} initial={goalPlan ?? {}} note="Plan ilk ay kapanışından başlar; her ay getiri işler, birikim eklenir." onClose={() => setEditing(false)}
      onSave={v => savePlan({ id: 'goal', ...v, updatedAt: Date.now() })} />}
  </>
}
