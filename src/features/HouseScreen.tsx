import { useState } from 'react'
import { monthName, useData, useShow } from '../app/data'
import { AnalysisHeader, FromFile, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Empty, Money, Stat } from '../components/ui'
import { savePlan } from '../db/repo'
import { housePlan, type CheckId, type HouseMonth } from '../engine/house'
import { plain } from '../engine/numbers'
import type { HousePlan } from '../engine/plans'

const SPECS: ReadonlyArray<Spec<Exclude<keyof HousePlan, 'id' | 'updatedAt'>>> = [
  { key: 'homeValue', label: 'Evin değeri, $', kind: 'number' }, { key: 'downPayment', label: 'Peşinat ve masraflar, $', kind: 'number' },
  { key: 'loan', label: 'Kredi, $', kind: 'number' }, { key: 'loanMonths', label: 'Kredi vadesi, ay', kind: 'number' },
  { key: 'loanRate', label: 'Aylık kredi faizi, %', kind: 'rate' }, { key: 'rentTl', label: 'Bugünkü aylık kira, ₺', kind: 'number' },
  { key: 'rentGrowth', label: 'Yıllık kira artışı, %', kind: 'rate', signed: true }, { key: 'fxGrowth', label: 'Doların yıllık artışı, %', kind: 'rate', signed: true },
  { key: 'homeGrowth', label: 'Evin yıllık değer artışı, %', kind: 'rate', signed: true, hint: 'Dolar olarak' }, { key: 'portfolioReturn', label: 'Portföyün yıllık getirisi, %', kind: 'rate', signed: true },
  { key: 'contribution', label: 'Aylık katkı, $', kind: 'number' }, { key: 'buffer', label: 'Elde kalması gereken, $', kind: 'number', hint: 'Peşinattan sonra portföyde' },
  { key: 'shock', label: 'Dayanılması istenen düşüş, %', kind: 'rate' }, { key: 'pressureLimit', label: 'Taksitin kiradan fazlası en çok, $', kind: 'number', hint: 'Aylık, ilk üç yılın ortalaması' },
  { key: 'burdenLimit', label: 'Taksit maaşın en çok yüzde kaçı?', kind: 'rate' },
]
type Write = (v: number) => string
const CHECKS: Record<CheckId, (m: HouseMonth, p: HousePlan, usd: Write, signedUsd: Write) => [string, string]> = {
  down: (m, p, usd) => ['Peşinat çıkıyor', `Portföy ${usd(m.portfolio)}, peşinat ${usd(p.downPayment)}`],
  buffer: (m, p, usd) => ['Peşinattan sonra yeterli para kalıyor', `Kalan ${usd(m.afterDown)}, sınır ${usd(p.buffer)}`],
  shock: (m, p, usd) => [`Piyasa %${plain(p.shock * 100, 0)} düşse de kalıyor`, `Düşüşten sonra ${usd(m.afterShock)}, sınır ${usd(p.buffer)}`],
  pressure: (m, p, usd, signedUsd) => ['Taksit kirayı fazla aşmıyor', `Aylık fark ${signedUsd(m.pressure)}, sınır ${usd(p.pressureLimit)}`],
  burden: (m, p) => ['Taksit maaşa göre uygun', m.burden === null ? 'Son ayların maaşı yazılmamış' : `Maaşın %${plain(m.burden * 100, 0)} kadarı, sınır %${plain(p.burdenLimit * 100, 0)}`],
}

export default function HouseScreen() {
  const { results, plans, usdTry, unit, closeRate } = useData()
  const { show, signed, convert } = useShow()
  const [editing, setEditing] = useState(false)
  const plan = plans.find(p => p.id === 'house'), retire = plans.find(p => p.id === 'retirement'), last = results.at(-1)
  const salary = results.findLast(r => r.record.salary !== null)?.record.salary ?? null
  const result = plan && last && usdTry ? housePlan(plan, { month: last.month, portfolio: last.close, usdTry, salary, until: retire?.retireAt ?? null }) : null
  const list = (title: string, m: HouseMonth) => <Card title={title}>{m.checks.map(c => { const [label, hint] = CHECKS[c.id](m, plan!, v => show(v), v => signed(v))
    return <div className="check" key={c.id}><span className={'badge ' + (c.ok === null ? '' : c.ok ? 'badge-success' : 'badge-warning')}>{c.ok === null ? 'Bilinmiyor' : c.ok ? 'Tamam' : 'Olmuyor'}</span><span><strong>{label}</strong><span className="subtle" style={{ display: 'block' }}>{hint}</span></span></div> })}</Card>
  const best = result?.nearest
  return <>
    <AnalysisHeader title="Ev" subtitle={unit === 'TRY' && closeRate ? `Ne zaman alınabilir, emekliliğe etkisi ne; 1 dolar ${plain(closeRate, 2)} ₺` : 'Ne zaman alınabilir, emekliliğe etkisi ne'}>{last && <button className={'btn btn-sm ' + (plan ? 'btn-secondary' : 'btn-primary')} onClick={() => setEditing(true)}>{plan ? 'Planı değiştir' : 'Planı yaz'}</button>}</AnalysisHeader>
    {!last || !usdTry ? <Card><Empty title="Bir ay kapanışı ve dolar kuru gerekiyor">Portföyünün bugünkü değeri oradan alınır.</Empty></Card>
      : !plan || !result || !best ? <Card><Empty title="Ev planı yazılmamış">Evin fiyatını, peşinatı ve krediyi yaz; hangi ay alabileceğin burada çıksın. <FromFile /></Empty></Card> : <>
        <Card title="En erken ne zaman?">
          <div className="stat">{!result.first ? 'Bu koşullarla olmuyor' : result.first.index === 0 ? 'Bugün alınabilir' : monthName(result.first.month)}</div>
          <p className="muted">{result.first ? result.first.index === 0 ? 'Dört koşul da bugünkü portföyle sağlanıyor.' : `${result.first.index} ay sonra, portföy ${show(result.first.portfolio)} olunca dört koşul birlikte sağlanıyor.` : `En yakın ay ${monthName(best.month)}. Hangi koşulun tutmadığı aşağıda.`}</p>
        </Card>
        <div className={result.first?.index === 0 ? undefined : 'grid grid-2'}>{list('Bugün', result.today)}{best.index > 0 && list(monthName(best.month), best)}</div>
        <div className="grid grid-3">
          <Stat label="İlk taksit" hint={`${monthName(best.month)} alınırsa; kur arttıkça dolar karşılığı düşer`}>{show(best.payment)}</Stat>
          <Stat label="Taksit − kira" hint="Aylık, ilk üç yılın ortalaması">{signed(best.pressure)}</Stat>
          <Stat label="Alımdan sonra kalan" hint="Portföyde"><Money value={convert(best.afterDown)} /></Stat>
        </div>
        {result.end ? <Card title={`Emeklilikte, ${monthName(result.end.month)}`}><div className="table-wrap"><table className="table">
          <thead><tr><th /><th className="n">Ev almazsan</th><th className="n">Ev alırsan</th></tr></thead><tbody>
            <tr><td><strong>Portföy</strong></td><td className="n"><Money value={convert(result.end.without)} /></td><td className="n"><Money value={convert(result.end.withHouse)} /></td></tr>
            <tr><td><strong>Evin borçsuz değeri</strong></td><td className="n">–</td><td className="n"><Money value={convert(result.end.equity)} /></td></tr>
            <tr><td><strong>Toplam</strong><small>Ev almazsan emeklilikte kira sürer</small></td><td className="n"><Money value={convert(result.end.without)} /></td><td className="n"><Money value={convert(result.end.withHouse + result.end.equity)} /></td></tr>
          </tbody></table></div></Card> : result.first && <p className="muted">Emeklilik planını yazarsan evin emekliliğe etkisi de burada çıkar.</p>}
      </>}
    {editing && <PlanDialog title="Ev planı" specs={SPECS} initial={plan ?? { shock: 0.25, burdenLimit: 0.4 }} onClose={() => setEditing(false)}
      onSave={v => savePlan({ id: 'house', ...v, updatedAt: Date.now() })} />}
  </>
}
