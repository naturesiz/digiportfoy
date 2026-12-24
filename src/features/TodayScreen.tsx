import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { monthName, shortMonth, useData } from '../app/data'
import { TimeChart } from '../components/charts'
import { Card, Empty, Money, Notice, PageHeader, Rate, Stat } from '../components/ui'
import { useAction } from '../components/useAction'
import { db } from '../db/db'
import { demoData } from '../db/demo'
import { replaceAll } from '../db/repo'
import { shiftMonth, yearly } from '../engine/months'
import { usCpi } from '../engine/cpi'
import { lastTwelve, performance } from '../engine/performance'
import { percent, plain, signedUsd, usd } from '../engine/numbers'

const thousands = (v: number) => Math.abs(v) >= 10000 ? plain(v / 1000, 1) + ' B' : plain(v, 0)

export function TodayScreen() {
  const data = useData()
  const { results, today, meta, usdTry } = data
  const { error, busy, run } = useAction()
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
  const year = yearly(results).at(-1)
  const twelve = lastTwelve(results), recent = twelve && performance(twelve, usCpi), all = performance(results, usCpi)
  const changedAt = Number(meta.get('changedAt') ?? 0), backupAt = Number(meta.get('backupAt') ?? 0)
  const stale = meta.get('demo') !== true && changedAt > backupAt
  return <>
    <PageHeader title="Bugün" subtitle={last ? `${monthName(last.month)} kapanışına göre` : 'Henüz ay kapanışı yok'} />
    {(!last || last.month < due) && <Notice>{monthName(last ? shiftMonth(last.month, 1) : due)} henüz kapatılmadı. <Link className="link" to={'/kapanis/' + (last ? shiftMonth(last.month, 1) : due)}><u>Ayı kapat</u></Link></Notice>}
    {stale && <Notice>{backupAt ? 'Son yedekten sonra değişiklik yaptın.' : 'Henüz yedek almadın.'} <Link className="link" to="/ayarlar"><u>Yedek al</u></Link></Notice>}
    {last && year && <>
      <div><div className="stat-label">Toplam portföy</div><div className="hero">{usd(last.close)}</div>
        {last.property > 0 && <p className="muted">Ayrıca mülk: {usd(last.property)}</p>}
        {(last.record.usdTry ?? usdTry) && <p className="muted">{plain(last.close * (last.record.usdTry ?? usdTry!), 0)} ₺, kur {plain(last.record.usdTry ?? usdTry!, 2)}</p>}
        <p className="page-subtitle">Bu ay yatırımdan <Money value={last.result} signed /> (<Rate value={last.rate} />), net katkı {signedUsd(last.contribution - last.withdrawal)}</p></div>
      <div className="grid grid-2">
        <Stat label={`${year.year} getirisi`} hint={<Money value={year.result} signed />}><Rate value={year.rate} /></Stat>
        {recent && recent.total !== null && <Stat label="Son 12 ay" hint={recent.real?.to === last.month && recent.real.total !== null ? `Enflasyon düşülünce ${percent(recent.real.total)}` : 'Katkılar hariç'}><Rate value={recent.total} /></Stat>}
        <Stat label="Baştan beri getiri" hint={all?.annual != null ? `Yılda ortalama ${percent(all.annual)}` : `${monthName(results[0]!.month)} ayından beri, katkılar hariç`}><Rate value={last.index - 1} /></Stat>
        <Stat label="Zirveden uzaklık" hint="Katkılar hariç"><Rate value={last.drawdown > -0.0005 ? 0 : last.drawdown} /></Stat>
      </div>
      <Card title="Portföy değeri, dolar">
        <TimeChart kind="line" label="Portföyün ay sonu değeri" format={thousands}
          points={results.map(r => ({ label: shortMonth(r.month), value: r.close, tip: <><strong>{usd(r.close)}</strong>{monthName(r.month)}</> }))} />
      </Card>
    </>}
  </>
}
