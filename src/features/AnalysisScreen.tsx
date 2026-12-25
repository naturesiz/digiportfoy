import { useState } from 'react'
import { amount, monthName, shortMonth, signedAmount, useData, useShow } from '../app/data'
import { ShareBars, TimeChart } from '../components/charts'
import { PieChart } from '../components/diagrams'
import { AnalysisHeader, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Empty, Money, Rate, Stat } from '../components/ui'
import { savePlan } from '../db/repo'
import { usCpi } from '../engine/cpi'
import { goalProgress } from '../engine/goal'
import { trCpi } from '../engine/market'
import { classResults, currencySplit, shiftMonth, yearly } from '../engine/months'
import { yearPeriods } from '../engine/periods'
import { rollingXirr } from '../engine/history'
import { rollingYear } from '../engine/performance'
import { moving } from '../engine/cashflow'
import { AccountsCard, ActiveCard, ClassMonthsCard, NetWorthCard } from './GroupsCard'
import { GoalYearsCard } from './GoalYearsCard'
import { HourCard } from './HourCard'
import { ReturnsCard } from './ReturnsCard'
import { VersusCard } from './VersusCard'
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
  const groups = classResults(seen, accounts), split = last ? currencySplit(last, accounts) : null
  const from = last && cpi(shiftMonth(seen.find(r => r.month.startsWith(last.month.slice(0, 4)))!.month, -1)), to = last && cpi(last.month), prices = from && to ? to.value / from.value : null
  const goalPlan = plans.find(p => p.id === 'goal'), goal = goalPlan ? goalProgress(inUsd, goalPlan) : null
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
      <VersusCard />
      <div className="grid grid-3">
        <Stat label="En iyi ay" hint={monthName(best[0]!.month)}><Rate value={best[0]!.rate} /></Stat>
        <Stat label="En kötü ay" hint={monthName(best.at(-1)!.month)}><Rate value={best.at(-1)!.rate} /></Stat>
        <Stat label="En derin düşüş" hint="Aylık kapanışlara göre, zirveden"><Rate value={Math.min(...results.map(r => r.drawdown))} /></Stat>
      </div>
      <Card title="Aylık getiri, %"><TimeChart kind="bars" label="Aylık getiri oranı" format={v => plain(v, 1)} others={rated.length > 12 ? [{ name: '12 ay ortalaması', values: moving(rated.map(r => r.rate! * 100), 12) }] : []}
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
      <thead><tr><th>Sınıf</th><th className="n">Değer</th><th className="n">Pay</th><th className="n">Bu ay</th><th className="n">Yıl başından beri</th><th className="n">Oran</th><th className="n">Enflasyon düşünce</th></tr></thead>
      <tbody>{groups.map(g => <tr key={g.assetClass}><td><strong>{g.assetClass}</strong>{g.share === null && <small>Toplama girmez</small>}</td><td className="n"><Money value={g.close} /></td><td className="n">{g.share === null ? '–' : plain(g.share * 100, 1) + '%'}</td>
        <td className="n"><Money value={g.month} signed /></td><td className="n"><Money value={g.year} signed /></td><td className="n"><Rate value={g.yearRate} /></td><td className="n"><Rate value={g.yearRate === null || prices === null ? null : (1 + g.yearRate) / prices - 1} /></td></tr>)}</tbody>
    </table></div>
      {split ? <ShareBars full={1} items={[['Dolar ve diğer döviz', split.foreign], ['TL', split.tl], ['Altın ve emtia', split.commodity]].map(([label, share]) => ({ label: label as string, share: Math.max(0, share as number), text: plain((share as number) * 100, 1) + '%' }))} /> : <p className="field-hint">TL, döviz ve emtia paylarını görmek için Ayarlar’da her hesabın TL payını yaz.</p>}
      {prices === null && <p className="field-hint">{monthName(last.month)} enflasyonu henüz yayınlanmadığı için son sütun boş.</p>}</Card>}
    {goalPlan && inUsd.length > 0 && <GoalYearsCard last={inUsd.at(-1)!} plan={goalPlan} />}
    <HourCard results={results} />
    {last && <AccountsCard results={seen} cpi={cpi} />}
    <ClassMonthsCard results={seen} />
    {last && <div className="grid grid-wide"><NetWorthCard last={last} /><ActiveCard groups={groups} /></div>}
    {picked && <Card title="Eldeki ürünlerin dağılımı"><div className="split">
      <PieChart label="Eldeki ürünlerin sınıflara dağılımı" slices={classes.map(c => ({ name: c.label, value: byClass.get(c.label)! }))} format={v => amount(v, unit)} total={amount(value, unit)} picked={picked} onPick={setStock} />
      <div><h3 className="section-title">{picked}, {inClass.length} ürün</h3><div className="list">{inClass.map(p => <div className="list-row" key={p.asset.id}><span className="grow"><strong>{p.asset.ticker}</strong><span className="subtle small">sınıfın %{plain(classTotal ? p.value! / classTotal * 100 : 0, 1)} kadarı{p.cost !== null && `, maliyet ${amount(p.cost, unit)}`}</span></span>
        <span className="num" style={{ textAlign: 'right' }}><strong>{amount(p.value!, unit)}</strong>{p.unrealised !== null && <span className="small"><Money value={p.unrealised} signed /> <Rate value={p.unrealisedRate} /></span>}</span></div>)}</div></div>
    </div></Card>}
    {editing && <PlanDialog title="Hedef" specs={GOAL} initial={goalPlan ?? {}} note="Plan ilk ay kapanışından başlar; her ay getiri işler, birikim eklenir." onClose={() => setEditing(false)}
      onSave={v => savePlan({ ...goalPlan, id: 'goal', ...v, updatedAt: Date.now() })} />}
  </>
}
