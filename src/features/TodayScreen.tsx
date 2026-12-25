import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { amount, monthName, shortMonth, signedAmount, useData } from '../app/data'
import { TimeChart } from '../components/charts'
import { usePeriod } from '../components/period'
import { PieChart } from '../components/diagrams'
import { Card, Empty, Money, Notice, PageHeader, Rate, Stat } from '../components/ui'
import { useAction } from '../components/useAction'
import { db } from '../db/db'
import { demoData } from '../db/demo'
import { replaceAll } from '../db/repo'
import { usCpi } from '../engine/cpi'
import { growth } from '../engine/history'
import { trCpi } from '../engine/market'
import { classResults, shiftMonth, yearly } from '../engine/months'
import { compact, percent, plain } from '../engine/numbers'
import { lastTwelve, performance } from '../engine/performance'
import { byDate, computePositions, factor, totals } from '../engine/positions'
import { LedgerRow } from './LedgerRow'
import { PlansCard } from './PlansCard'

export function TodayScreen() {
  const data = useData()
  const { results, view, today, meta, usdTry, unit, closeRate, transactions, assets, accounts } = data
  const { error, busy, run } = useAction(), period = usePeriod(view.map(r => r.month))
  const linked = useLiveQuery(() => db.sync.count()) === 1
  const last = results.at(-1)
  if (!last && !data.transactions.length) return <>
    <PageHeader title="Hoş geldin" subtitle="Verilerin cihazında durur." />
    <Card><Empty title="Henüz kayıt yok">
      <span>Eski kayıtlarını içe aktar, ilk işlemini yaz ya da uygulamayı uydurma örnek veriyle gez.</span>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="actions" style={{ justifyContent: 'center' }}>
        {!linked && <button className="btn btn-primary" disabled={busy} onClick={() => run(() => replaceAll(demoData(today.slice(0, 7)), { demo: true }))}>Örnek veriyle gez</button>}
        <Link className="btn btn-secondary" to="/ayarlar">İçe aktar ya da bağlan</Link>
        <Link className="btn btn-secondary" to="/islemler">İşlem yaz</Link>
      </div>
    </Empty></Card>
  </>

  const due = shiftMonth(today.slice(0, 7), -1)
  const now = view.at(-1), year = yearly(view).at(-1), cpi = unit === 'TRY' ? trCpi : usCpi
  const twelve = lastTwelve(view), recent = twelve && performance(twelve, cpi), all = performance(view, cpi)
  const changedAt = Number(meta.get('changedAt') ?? 0), backupAt = Number(meta.get('backupAt') ?? 0)
  const stale = meta.get('demo') !== true && changedAt > backupAt
  const positions = computePositions(transactions, assets, unit, undefined, usdTry), sum = totals(positions)
  const moved = positions.filter(p => p.quantity > 0 && p.unrealised !== null).sort((a, b) => b.unrealised! - a.unrealised!)
  const up = moved.filter(p => p.unrealised! > 0).slice(0, 4), down = moved.filter(p => p.unrealised! < 0).slice(-4).reverse()
  const income = transactions.filter(t => t.type === 'income' && t.date.startsWith(today.slice(0, 4))).reduce<number | null>((s, t) => { const f = factor(t, unit); return s === null || f === null ? null : s + (t.quantity * t.price - t.fee) * f }, 0)
  const classes = classResults(view, accounts).filter(c => c.share !== null && c.close > 0)
  const source = growth(view.slice(-1), 'month')[0]!
  // Son bir iki ayın endeksi daha yayınlanmamış olabilir; o aylar olduğu gibi kalır.
  const known = view.findLast(r => cpi(r.month))?.month, base = known ? cpi(known)!.value : null
  const real = (month: string, v: number) => { const at = cpi(month)?.value; return base === null || !known ? null : month > known ? v : at ? v * base / at : null }
  const latest = [...transactions].sort(byDate).slice(-5).reverse()
  return <>
    <PageHeader title="Bugün" subtitle={last ? `${monthName(last.month)} kapanışına göre` : 'Henüz ay kapanışı yok'} />
    {(!last || last.month < due) && <Notice>{monthName(last ? shiftMonth(last.month, 1) : due)} henüz kapatılmadı. <Link className="link" to={'/kapanis/' + (last ? shiftMonth(last.month, 1) : due)}><u>Ayı kapat</u></Link></Notice>}
    {stale && <Notice>{backupAt ? 'Son yedekten sonra değişiklik yaptın.' : 'Henüz yedek almadın.'} <Link className="link" to="/ayarlar"><u>Yedek al</u></Link></Notice>}
    {last && now && year && <>
      <div><div className="stat-label">Toplam portföy</div><div className="hero">{amount(now.close, unit)}</div>
        {closeRate && <p className="muted">{unit === 'USD' ? amount(last.close * closeRate, 'TRY') : amount(last.close, 'USD')}, kur {plain(closeRate, 2)}</p>}
        {now.property > 0 && <p className="muted">Ayrıca mülk: {amount(now.property, unit)}</p>}
        <p className="page-subtitle">{monthName(last.month)} getirisi <Money value={now.result} signed /> (<Rate value={now.rate} />)</p>
        {now.open > 0 && <div className="flow-sums today-sums"><span>{monthName(now.month)} değişimi <strong className={now.close < now.open ? 'down' : 'up'}>{signedAmount(now.close - now.open, unit)}</strong></span>
          {([['Maaştan', source.saving], [source.outside < 0 ? 'Portföy dışında kalan' : 'Dışarıdan', source.outside], ['Yatırım', source.result]] as const).filter(x => Math.abs(x[1]) >= 0.5).map(([name, v]) => <span key={name}>{name} <strong>{signedAmount(v, unit)}</strong></span>)}</div>}</div>
      <div className="grid grid-tiles">
        <Stat label={`${year.year} getirisi`} hint={<Money value={year.result} signed />}><Rate value={year.rate} /></Stat>
        {recent && recent.total !== null && <Stat label="Son 12 ay" hint={recent.real?.to === last.month && recent.real.total !== null ? `Enflasyon düşülünce ${percent(recent.real.total)}` : 'Katkılar hariç'}><Rate value={recent.total} /></Stat>}
        <Stat label="Baştan beri getiri" hint={all?.annual != null ? `Yılda ortalama ${percent(all.annual)}` : `${monthName(results[0]!.month)} ayından beri, katkılar hariç`}><Rate value={now.index - 1} /></Stat>
        <Stat label="Zirveden uzaklık" hint="Katkılar hariç"><Rate value={now.drawdown > -0.0005 ? 0 : now.drawdown} /></Stat>
        <Stat label={`${year.year} net katkısı`} hint={`${year.months} ayda eklediğin`}><Money value={year.net} /></Stat>
        {sum.count > 0 && <Stat label="Eldeki ürünlerde kâr/zarar" hint={<><Rate value={sum.unrealisedRate} />, maliyet <Money value={sum.cost} /></>}><Money value={sum.unrealised} signed /></Stat>}
        {transactions.length > 0 && <Stat label="Satışlardan kâr/zarar" hint="Baştan beri"><Money value={sum.realised} signed /></Stat>}
        {transactions.length > 0 && <Stat label={`${today.slice(0, 4)} temettüsü`} hint={<>Baştan beri <Money value={sum.income} /></>}><Money value={income} /></Stat>}
      </div>
      <Card title="Portföy değeri">
        <TimeChart kind="line" label="Portföyün ay sonu değeri" name="O günün parasıyla" format={compact} others={[{ name: 'Son ayın parasıyla', values: view.map(r => real(r.month, r.close)) }]}
          points={view.map(r => ({ label: shortMonth(r.month), value: r.close, tip: <><strong>{amount(r.close, unit)}</strong>{real(r.month, r.close) !== null && <>Son ayın parasıyla {amount(real(r.month, r.close)!, unit)}<br /></>}{monthName(r.month)}</> }))} />
      </Card>
      <PlansCard />
      <div className="grid grid-wide">
        {classes.length > 0 && <Card title="Neye yatırılı?"><PieChart label="Portföyün sınıflara dağılımı" slices={classes.toSorted((a, b) => b.close - a.close).map(c => ({ name: c.assetClass, value: c.close }))} format={v => amount(v, unit)} total={amount(now.close, unit)} /></Card>}
        <Card title="Aylık getiri">{period.picker && <div className="controls spaced">{period.picker}</div>}<TimeChart kind="bars" label="Aylık getiri" format={compact}
          points={view.filter(r => period.shows(r.month)).map(r => ({ label: shortMonth(r.month), value: r.result, tip: <><strong>{signedAmount(r.result, unit)}</strong>{percent(r.rate)}<br />{monthName(r.month)}</> }))} /></Card>
      </div>
    </>}
    {moved.length > 0 && <div className="grid grid-wide">
      {([['En çok kazandıranlar', up], ['En çok kaybettirenler', down]] as const).map(([title, list]) => list.length > 0 && <Card key={title} title={title} action={<Link to="/varliklar">Hepsi</Link>}>
        <div className="list">{list.map(p => <div className="list-row" key={p.asset.id}><span className="grow"><strong>{p.asset.ticker}</strong><span className="subtle small">değer <Money value={p.value} /></span></span>
          <span className="num" style={{ textAlign: 'right' }}><Money value={p.unrealised} signed /><span className="small"><Rate value={p.unrealisedRate} /></span></span></div>)}</div></Card>)}
    </div>}
    {latest.length > 0 && <Card title="Son işlemler" action={<Link to="/islemler">Hepsi</Link>}><div className="list">{latest.map(t => <LedgerRow key={t.id} t={t} />)}</div></Card>}
  </>
}
