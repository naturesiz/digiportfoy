import { useMemo, useState } from 'react'
import { amount, monthName, shortMonth, signedAmount, useData } from '../app/data'
import { Matrix, TimeChart } from '../components/charts'
import { StackChart, StepChart } from '../components/diagrams'
import { AnalysisHeader } from '../components/PlanForm'
import { Card, Empty, Rate, Stat } from '../components/ui'
import { contributionBase, drawdowns, growth, lossFrequency, monthsUnder, oddMonths, rollingSharpe, rollingVolatility, wealthSteps } from '../engine/history'
import { propertyIds } from '../engine/months'
import { compact, percent, plain } from '../engine/numbers'
import { yearPeriods } from '../engine/periods'
import { startRiskPlan } from '../engine/risk'
import { monthlyScores } from '../engine/score'
import { ScoreScatter } from './ScoreMaps'

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

export default function HistoryScreen() {
  const { results, view, accounts, plans, unit } = useData()
  const [range, setRange] = useState('')
  const excluded = useMemo(() => propertyIds(accounts), [accounts])
  const last = view.at(-1), money = unit === 'TRY' ? 'TL' : 'dolar'
  const header = <AnalysisHeader title="Geçmiş" subtitle={`Portföyün neden arttı, ne zaman düştü; ${money} bazında`} />
  if (!last) return <>{header}<Card><Empty title="Geçmiş için bir ay kapanışı gerekiyor">Ayı kapatınca servetinin neden değiştiği burada çıkar.</Empty></Card></>
  const show = (v: number) => amount(v, unit), years = yearPeriods(view)
  const picked = range === 'all' ? view : range.length === 4 ? view.filter(r => r.month.startsWith(range)) : view.filter(r => r.month === range), list = picked.length ? picked : [last]
  const steps = wealthSteps(list, accounts, excluded), base = contributionBase(view), gain = last.close - base.at(-1)!
  const often = lossFrequency(view), falls = drawdowns(view).toReversed(), low = Math.min(...view.map(r => r.drawdown))
  const six = rollingVolatility(view, 6), twelve = new Map(rollingVolatility(view, 12).map(v => [v.month, v.value]))
  const riskFree = (plans.find(p => p.id === 'risk') ?? startRiskPlan()).riskFree, sharpe = rollingSharpe(results, riskFree)
  const scores = new Map(monthlyScores(results).map(s => [s.month, s])), pairs = results.flatMap(r => { const s = scores.get(r.month); return s && r.rate !== null ? [{ month: r.month, score: s.score, rate: r.rate }] : [] })
  const odd = oddMonths(results, percent), under = monthsUnder(view)
  const biggest = Math.max(0.001, ...view.map(r => Math.abs(r.rate ?? 0)))
  return <>
    {header}
    <Card title="Servetin neden değişti?" action={<select className="select" style={{ width: 'auto' }} aria-label="Dönem" value={range || last.month} onChange={e => setRange(e.target.value)}>
      <option value="all">Baştan beri</option><optgroup label="Yıllar">{years.toReversed().map(y => <option key={y.year}>{y.year}</option>)}</optgroup><optgroup label="Aylar">{view.toReversed().map(r => <option key={r.month} value={r.month}>{monthName(r.month)}</option>)}</optgroup></select>}>
      <StepChart steps={steps} format={(v, signed) => signed ? signedAmount(v, unit) : show(v)} />
      <p className="field-hint">Mavi: senin eklediğin ya da çektiğin para. Yeşil ve kırmızı: yatırımın kazancı ve kaybı. Mülk sayılmaz.</p>
    </Card>
    <GrowthCard />
    {years.length > 1 && <Card title="Yıl yıl servet basamakları"><div className="year-steps">{growth(view, 'year').map(g => <section key={g.key}><h3 className="heat-year">{g.key}{g.months < 12 && `, ${g.months} ay`}</h3>
      <StepChart format={(v, signed) => signed ? signedAmount(v, unit) : show(v)} steps={[{ label: 'Açılış', kind: 'total', value: g.open }, ...([['Maaştan artan', 'flow', g.saving], [g.outside < 0 ? 'Portföy dışında kalan' : 'Dışarıdan eklenen', 'flow', g.outside], ['Yatırım', 'result', g.result], ['Açıklanamayan fark', 'flow', g.gap]] as const).filter(s => Math.abs(s[2]) >= 0.5).map(([label, kind, value]) => ({ label, kind, value })), { label: 'Kapanış', kind: 'total', value: g.close }]} /></section>)}</div></Card>}
    <Card title="Portföyün ne kadarını sen koydun?">
      <TimeChart kind="line" label="Portföy ve koyduğun para" name="Portföy" format={compact} others={[{ name: 'Koyduğun para', values: base }]}
        points={view.map((r, i) => ({ label: shortMonth(r.month), value: r.close, tip: <><strong>{show(r.close)}</strong>Koyduğun {show(base[i]!)}<br />Yatırımdan {signedAmount(r.close - base[i]!, unit)}<br />{monthName(r.month)}</> }))} />
      <p className="field-hint">Koyduğun para {show(base.at(-1)!)}, yatırımın {gain >= 0 ? 'kattığı' : 'götürdüğü'} {show(Math.abs(gain))}. Koyduğun paraya ilk kaydın başındaki portföy de dahildir.</p>
    </Card>
    <Card title="Ay ay getiri">
      <Matrix label="Aylık getiriler" corner="Ay" columns={years.map(y => ({ text: y.year }))}
        rows={[...MONTHS.map((text, i) => ({ text, cells: years.map(y => { const rate = y.months[i]?.rate ?? null; return { text: rate === null ? '–' : plain(rate * 100, 1) + '%', tone: (rate ?? 0) / biggest } }) })),
          { text: 'Yıl', cells: years.map(y => ({ text: y.total.rate === null ? '–' : plain(y.total.rate * 100, 1) + '%', tone: (y.total.rate ?? 0) / biggest / 3 })) }]} />
    </Card>
    <Card title="Kontrol edilecek aylar">{odd.length ? <><div className="table-wrap"><table className="table"><tbody>{odd.slice(0, 8).map(o => <tr key={o.month + o.text}><td><strong>{monthName(o.month)}</strong></td><td>{o.text}</td></tr>)}</tbody></table></div>
      {odd.length > 8 && <details><summary className="link">Öteki {odd.length - 8} kayıt</summary><div className="table-wrap"><table className="table"><tbody>{odd.slice(8).map(o => <tr key={o.month + o.text}><td><strong>{monthName(o.month)}</strong></td><td>{o.text}</td></tr>)}</tbody></table></div></details>}
      <p className="field-hint">Yanlış oldukları anlamına gelmez; bir kez bakmaya değer.</p></> : <p className="muted">Eksik ya da alışılmadık ay yok.</p>}</Card>
    {often && <Card title="Ne sıklıkta kaybettirdi?"><div className="grid grid-3">
      <Stat label="Kayıpla kapanan ay" hint={`${often.months} ayın yüzde ${plain(often.losses / often.months * 100, 0)} kadarı; arka arkaya en çok ${often.streak}`}>{often.losses}</Stat>
      <Stat label="Kazançlı ayın ortalaması" hint={`${often.months - often.losses} ay`}><Rate value={often.averageGain} /></Stat>
      <Stat label="Kayıplı ayın ortalaması" hint={`${often.losses} ay`}><Rate value={often.averageLoss} /></Stat></div>
      <p className="field-hint">Bütün ayların ortalaması {percent(often.mean, 2)}.{often.margin !== null && ` Bu kadar ayla gerçek ortalaman %95 olasılıkla ${percent(often.mean - often.margin, 2)} ile ${percent(often.mean + often.margin, 2)} arasında${often.mean - often.margin < 0 ? '; yani kazancın şans olup olmadığı henüz ayırt edilemiyor' : ''}.`}</p>
    </Card>}
    <Card title="Zirveden uzaklık, %">
      {low < -1e-9 ? <>
        <TimeChart kind="line" label="Zirveden uzaklık" format={v => plain(v, 1)} height={180} range={[low * 100, 0]} points={view.map(r => ({ label: shortMonth(r.month), value: r.drawdown * 100, tip: <><strong>{r.drawdown < -1e-9 ? percent(r.drawdown) : 'Zirvede'}</strong>{monthName(r.month)}</> }))} />
        <h3 className="section-title section-gap">Kaç aydır zirvenin altında?</h3>
        <TimeChart kind="bars" neutral label="Zirvenin altında geçen ay sayısı" format={v => Number.isInteger(v) ? plain(v, 0) : ''} height={150} points={under.map(u => ({ label: shortMonth(u.month), value: u.months, tip: <><strong>{u.months ? `${u.months} aydır altında` : 'Zirvede'}</strong>{monthName(u.month)}</> }))} />
        <div className="table-wrap"><table className="table"><thead><tr><th>Düşüş</th><th className="n">Derinlik</th><th className="n">Zirve altında</th></tr></thead>
          <tbody>{falls.map(f => <tr key={f.bottom}><td><strong>{f.peak ? monthName(f.peak) : 'Kaydın başı'}</strong><small>En dip {monthName(f.bottom)}; {f.recovered ? `${monthName(f.recovered)} ayında toparladı` : 'henüz toparlamadı'}</small></td><td className="n"><Rate value={f.depth} /></td><td className="n">{f.months} ay</td></tr>)}</tbody></table></div>
        <p className="field-hint">Ay kapanışlarına göre; eklenen ve çekilen para sayılmaz.</p></> : <p className="muted">Hiçbir ay önceki zirvenin altında kapanmadı.</p>}
    </Card>
    {six.length > 1 && <Card title="Oynaklık, yıllık %">
      <TimeChart kind="line" label="Son 6 ve 12 ayın oynaklığı" name="Son 6 ay" format={v => plain(v, 0)} others={[{ name: 'Son 12 ay', values: six.map(v => { const n = twelve.get(v.month); return n === undefined ? null : n * 100 }) }]}
        points={six.map(v => ({ label: shortMonth(v.month), value: v.value * 100, tip: <><strong>{plain(v.value * 100, 1)}%</strong>{twelve.has(v.month) && <>Son 12 ay {plain(twelve.get(v.month)! * 100, 1)}%<br /></>}{monthName(v.month)}</> }))} />
      <p className="field-hint">Aylık getirilerin dalgalanması. Yükseliyorsa portföy daha sert inip çıkıyor.</p></Card>}
    {sharpe.length > 1 && <Card title="Riskin karşılığı, son 12 ay (Sharpe)">
      <TimeChart kind="line" label="Son 12 ayın Sharpe oranı" format={v => plain(v, 1)} points={sharpe.map(v => ({ label: shortMonth(v.month), value: v.value, tip: <><strong>{plain(v.value, 2)}</strong>{monthName(v.month)}</> }))} />
      <p className="field-hint">1 ve üstü iyi, 0’ın altı risksiz getiriden kötü. Dolar bazında; risksiz oran %{plain(riskFree * 100, 1)}.</p></Card>}
    <ScoreScatter pairs={pairs} />
  </>
}

/** Maaştan artan, dışarıdan eklenen ve yatırımın getirdiği; ay ay ya da yıl yıl. */
function GrowthCard() {
  const { view, unit } = useData(), [by, setBy] = useState<'month' | 'year'>('month')
  const list = growth(view, by), whole = growth(view, 'year'), add = (key: 'saving' | 'outside' | 'result') => whole.reduce((s, g) => s + g[key], 0), total = add('saving') + add('outside') + add('result')
  const rows = [['Maaştan artan', add('saving')], ['Dışarıdan eklenen', add('outside')], ['Yatırım', add('result')]] as const
  return <Card title="Portföyü büyüten ne?">
    <div className="controls spaced"><div className="segmented" role="group" aria-label="Büyümenin dönemi">{([['month', 'Ay ay'], ['year', 'Yıl yıl']] as const).map(([key, name]) => <button key={key} type="button" aria-pressed={by === key} onClick={() => setBy(key)}>{name}</button>)}</div></div>
    <StackChart label="Portföyü büyüten kaynaklar" height={240} format={compact} names={rows.map(r => r[0])} colors={['cat-1', 'cat-4', 'cat-3']}
      columns={list.map(g => ({ label: by === 'year' ? g.key : shortMonth(g.key), parts: [g.saving, g.outside, g.result], tip: <><strong>{signedAmount(g.saving + g.outside + g.result, unit)}</strong>Maaştan {signedAmount(g.saving, unit)}<br />Dışarıdan {signedAmount(g.outside, unit)}<br />Yatırım {signedAmount(g.result, unit)}<br />{by === 'year' ? g.key : monthName(g.key)}</> }))} />
    <div className="table-wrap"><table className="table"><thead><tr><th>Baştan beri</th><th className="n">Tutar</th><th className="n">Büyümedeki payı</th></tr></thead><tbody>{rows.map(([name, v]) => <tr key={name}><td><strong>{name}</strong></td><td className="n">{signedAmount(v, unit)}</td><td className="n">{total > 0 ? '%' + plain(v / total * 100, 0) : '–'}</td></tr>)}</tbody></table></div>
  </Card>
}
