import { useState } from 'react'
import { monthName, shortMonth, useData, useShow } from '../app/data'
import { Matrix, TimeChart } from '../components/charts'
import { AnalysisHeader, FromFile, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Empty, Stat } from '../components/ui'
import { savePlan } from '../db/repo'
import { usCpi } from '../engine/cpi'
import { monthsBetween } from '../engine/finance'
import { compact, plain } from '../engine/numbers'
import type { RetirementPlan } from '../engine/plans'
import { housePlan } from '../engine/house'
import { shiftMonth } from '../engine/months'
import { lastingYears, reaches, readiness, retireAges, retirement, returnOrder, sensitivities, spendReturnGrid, wealthPath, type Retirement, type RetirementCase } from '../engine/retirement'
import { PhasesCard } from './PhasesCard'

type Key = Exclude<keyof RetirementPlan, 'id' | 'returns' | 'updatedAt'> | 'low' | 'mid' | 'high'
const SPECS: ReadonlyArray<Spec<Key>> = [
  { key: 'birth', label: 'Doğum ayı', kind: 'month' }, { key: 'retireAt', label: 'Emeklilik ayı', kind: 'month' },
  { key: 'endAge', label: 'Plan kaç yaşına kadar?', kind: 'number' },
  { key: 'monthlySpend', label: 'Emeklilikte aylık harcama, $', kind: 'number', hint: 'Bugünkü dolarla' },
  { key: 'low', label: 'Temkinli yıllık getiri, %', kind: 'rate', signed: true, hint: 'Enflasyon ve masraf düşülmüş' }, { key: 'mid', label: 'Orta yıllık getiri, %', kind: 'rate', signed: true },
  { key: 'high', label: 'İyimser yıllık getiri, %', kind: 'rate', signed: true },
  { key: 'contribution', label: 'Aylık katkı, $', kind: 'number', empty: true, hint: 'Boşsa son 24 ayın ortalaması' },
  { key: 'pension', label: 'Aylık emekli maaşı, $', kind: 'number', hint: 'Yoksa 0' }, { key: 'pensionAge', label: 'Emekli maaşı yaşı', kind: 'number' },
  { key: 'reserve', label: 'Sonda kalsın istenen, $', kind: 'number', hint: 'Yoksa 0' },
]
/** Yol haritasındaki portföy eşikleri, dolar. */
const LIMITS = [100_000, 250_000, 500_000, 1_000_000, 2_000_000, 5_000_000]
const NAMES = ['Temkinli', 'Orta', 'İyimser']

export default function RetirementScreen() {
  const { results, plans, unit, closeRate } = useData()
  const { show, convert } = useShow()
  const [editing, setEditing] = useState(false)
  const plan = plans.find(p => p.id === 'retirement'), r = plan && retirement(results, plan, usCpi, plans)
  const start = <button className={'btn btn-sm ' + (plan ? 'btn-secondary' : 'btn-primary')} onClick={() => setEditing(true)}>{plan ? 'Planı değiştir' : 'Planı yaz'}</button>
  const paths = plan && r ? plan.returns.map(annual => wealthPath(r, plan, annual)) : null
  const longest = paths?.toSorted((a, b) => b.length - a.length)[0] ?? []
  const main = r?.cases[1], phased = r && plans.some(p => p.id === 'simulation' && p.phases[0] && p.phases[0].from <= shiftMonth(r.month, 1))
  return <>
    <AnalysisHeader title="Emeklilik" subtitle={unit === 'TRY' && closeRate ? `Bugünkü lirayla, enflasyon düşülmüş; 1 dolar ${plain(closeRate, 2)} ₺` : 'Bugünkü dolarla, enflasyon düşülmüş'}>{results.length > 0 && start}</AnalysisHeader>
    {!results.length ? <Card><Empty title="Emeklilik için bir ay kapanışı gerekiyor">Portföyünün bugünkü değeri oradan alınır.</Empty></Card>
      : !plan || !r || !main || !paths ? <Card><Empty title="Emeklilik planı yazılmamış">Ne zaman emekli olmak ve ayda ne kadar harcamak istediğini yaz; paranın yetip yetmediği burada çıksın. <FromFile /></Empty></Card> : <>
        <Card title={r.months ? `${monthName(plan.retireAt)}, ${plain(r.retireAge, 0)} yaşında` : 'Emeklilik ayı geldi'}>
          <div className="stat">{main.ratio === null ? 'Hedef portföyden para gerektirmiyor' : main.ratio >= 1 ? 'Para yetiyor' : `Gerekenin %${plain(Math.floor(main.ratio * 100), 0)} kadarı hazır olacak`}</div>
          <p className="muted">Orta getiriyle {show(main.projected)} birikir; ayda {show(plan.monthlySpend)} için {show(main.required)} gerekir. Hesap {plan.endAge} yaşına kadardır.</p>
        </Card>
        <div className="grid grid-3">
          <Stat label="Bugünkü gidere kaç yıl yeter?" hint={r.expenses ? `Getiri olmasa; son 12 ay gideri ${show(r.expenses)}` : 'Son 12 ayın gideri eksik'}>{r.runway === null ? '–' : plain(r.runway, 1) + ' yıl'}</Stat>
          <Stat label="Hedef harcamaya kaç yıl yeter?" hint="Getiri olmasa, bugün emekli olsan">{plain(r.targetRunway, 1)} yıl</Stat>
          <Stat label="Hesaba giren aylık katkı" hint={phased ? 'Katkı evrelerinden' : plan.contribution === null ? 'Son 24 ayın ortalaması' : 'Planda yazdığın'}>{show(r.contribution)}</Stat>
        </div>
        <Card title="Üç getiri varsayımı"><div className="table-wrap"><table className="table">
          <thead><tr><th />{NAMES.map((n, i) => <th key={n} className="n">{n}, %{plain(plan.returns[i]! * 100, 1)}</th>)}</tr></thead>
          <tbody>{([
            ['Birikecek', 'Emeklilik ayında', c => show(c.projected)], ['Gereken', 'Emeklilik ayında', c => show(c.required)],
            ['Karşılama', 'Birikecek ÷ gereken', c => c.ratio === null ? '–' : plain(c.ratio * 100, 0) + '%'],
            ['Gereken aylık katkı', 'Hedefi tam tutturmak için', c => c.contribution === null ? '–' : show(c.contribution)],
            ['Hiç eklemesen', 'Bugünkü portföy tek başına gerekenin ne kadarı', c => c.coast === null ? '–' : plain(c.coast * 100, 0) + '%'],
            ['Bugün emekli olsan gereken', 'Aynı harcamayla', c => show(c.requiredNow)],
          ] as Array<[string, string, (c: RetirementCase) => string]>).map(([label, hint, value]) => <tr key={label}><td><strong>{label}</strong><small>{hint}</small></td>{r.cases.map((c, i) => <td key={i} className="n">{value(c)}</td>)}</tr>)}</tbody>
        </table></div></Card>
        <Card title="Portföy yıllar içinde"><TimeChart kind="line" label="Orta getiriyle yıl yıl portföy" name="Orta" format={compact}
          others={[{ name: 'Temkinli', values: longest.map((_, i) => convert(paths[0]![i]?.value ?? NaN) || null) }, { name: 'İyimser', values: longest.map((_, i) => convert(paths[2]![i]?.value ?? NaN) || null) }]}
          points={longest.map((p, i) => ({ label: p.month.slice(0, 4), value: convert(paths[1]![i]?.value ?? 0) ?? 0, tip: <><strong>{show(paths[1]![i]?.value ?? 0)}</strong>Temkinli {show(paths[0]![i]?.value ?? 0)}<br />İyimser {show(paths[2]![i]?.value ?? 0)}<br />{Math.floor((Number(p.month.slice(0, 4)) - Number(plan.birth.slice(0, 4))) + (p.month.slice(5) < plan.birth.slice(5) ? -1 : 0))} yaş, {monthName(p.month)}</> }))}
          marks={[{ index: longest.findIndex(p => p.month >= plan.retireAt), label: 'Emeklilik' }].filter(m => m.index > 0)} />
          <p className="field-hint">{NAMES.map((n, i) => { const end = paths[i]!.at(-1)!; return end.value <= 0 ? `${n}: para ${monthName(end.month)} biter.` : `${n}: ${plan.endAge} yaşında ${show(end.value)} kalır.` }).join(' ')}</p></Card>
        {main.contribution !== null && main.contribution > r.contribution && <p className="muted">Orta varsayımda ayda {show(main.contribution - r.contribution)} daha eklersen hedefe ulaşırsın.</p>}
        <Details plan={plan} r={r} paths={paths} />
      </>}
    {editing && <PlanDialog title="Emeklilik planı" specs={SPECS} onClose={() => setEditing(false)}
      initial={plan ? { ...plan, low: plan.returns[0], mid: plan.returns[1], high: plan.returns[2] } : { endAge: 90, low: 0.01, mid: 0.02, high: 0.03, pension: 0, pensionAge: 65, reserve: 0 }}
      onSave={({ low, mid, high, ...v }) => savePlan({ id: 'retirement', ...v, returns: [low, mid, high], updatedAt: Date.now() })} />}
  </>
}

function Details({ plan, r, paths }: { plan: RetirementPlan; r: Retirement; paths: Array<ReturnType<typeof wealthPath>> }) {
  const { results, plans, loans, usdTry, unit } = useData()
  const { show, convert } = useShow()
  const ratio = (v: number | null) => v === null ? '–' : '%' + plain(v * 100, 0), ageAt = (m: string) => plain(Math.floor(monthsBetween(plan.birth, m) / 12), 0)
  const house = plans.find(p => p.id === 'house'), last = results.at(-1)!
  const home = house && usdTry ? housePlan(house, { month: last.month, portfolio: last.close, usdTry, salary: null, until: plan.retireAt }).first : null
  const out = paths[1]!.at(-1)!, pensionAt = shiftMonth(plan.birth, plan.pensionAge * 12)
  const events: Array<[string, string, string]> = [
    ...LIMITS.filter(v => v > r.portfolio).flatMap((v): Array<[string, string, string]> => { const m = reaches(plan, r, v); return m ? [[m, `Portföy ${show(v)} olur`, 'Orta getiriyle, bugünkü parayla']] : [] }),
    ...home ? [[home.month, 'Ev alınabilir', `Peşinat ${show(house!.downPayment)}`] as [string, string, string]] : [],
    ...loans.map((l): [string, string, string] => [l.closed ?? shiftMonth(l.month, l.months), `${l.name} biter`, 'Taksiti yatırıma ayırmak istersen katkı evresi ekle']).filter(e => e[0] > r.month),
    [plan.retireAt, 'Emeklilik', `Birikmesi beklenen ${show(r.cases[1].projected)}, gereken ${show(r.cases[1].required)}`],
    ...plan.pension > 0 ? [[pensionAt, 'Emekli maaşı başlar', `Ayda ${show(plan.pension)}`] as [string, string, string]] : [],
    [out.month, out.value <= 0 ? 'Para biter' : 'Planın sonu', out.value <= 0 ? 'Orta getiriyle' : `Orta getiriyle ${show(out.value)} kalır`],
  ].filter((e): e is [string, string, string] => e[0]! >= r.month).sort((a, b) => a[0].localeCompare(b[0]))
  const four = r.cases[1].projected * 0.04 / 12
  const grid = spendReturnGrid(plan, r), ages = retireAges(plan, r), order = returnOrder(plan, r), past = readiness(results, plan, usCpi)
  const spends = [0.6, 0.8, 1, 1.2, 1.4, 1.6].map(k => plan.monthlySpend * k)
  const yearly = paths[1]!.map((p, i) => ({ month: p.month, values: paths.map(list => list[i]?.value ?? 0) }))
  return <>
    <Card title="Yol haritası"><div className="table-wrap"><table className="table"><tbody>{events.map(([m, name, hint]) => <tr key={m + name}><td><strong>{name}</strong><small>{hint}</small></td><td className="n">{monthName(m)}<small>{ageAt(m)} yaş</small></td></tr>)}</tbody></table></div>
      <p className="field-hint">%4 kuralı: birikmesi beklenen paranın her yıl %4’ünü çekersen ayda {show(four)} eder; istediğin harcama{plan.pension > 0 ? ', emekli maaşı düşünce,' : ''} {show(Math.max(0, plan.monthlySpend - plan.pension))}. Bu kural 30 yıllık emeklilikler için bulunmuş kaba bir ölçüdür.</p></Card>
    <Card title="Hangi harcama ve getiride para yeter?"><Matrix label="Aylık harcama ve yıllık getiriye göre karşılama oranı" corner="Aylık harcama / getiri"
      columns={grid.returns.map((v, i) => ({ text: '%' + plain(v * 100, 1), current: i === 4 }))}
      rows={grid.spends.map((v, i) => ({ text: compact(convert(v) ?? 0) + (unit === 'TRY' ? ' ₺' : ' $'), current: i === 3, cells: grid.ratio[i]!.map(x => ({ text: ratio(x), tone: x === null ? 1 : (x - 1) * 2.5 })) }))} />
      <p className="field-hint">Birikecek paranın gerekene oranı; %100 ve üstü yeter. Çerçeveli kutu senin planın.</p></Card>
    <div className="grid grid-wide">
      <Card title="Bir şey değişirse"><div className="table-wrap"><table className="table"><thead><tr><th>Değişiklik</th><th className="n">Karşılama</th><th className="n">Fark</th></tr></thead><tbody>
        <tr><td><strong>Planın</strong></td><td className="n">{ratio(r.cases[1].ratio)}</td><td className="n">–</td></tr>
        {sensitivities(plan, r).map(c => { const d = c.ratio === null || r.cases[1].ratio === null ? null : Math.round(c.ratio * 100) - Math.round(r.cases[1].ratio * 100)
          return <tr key={c.label}><td>{c.label}</td><td className="n">{ratio(c.ratio)}</td><td className="n">{d === null ? '–' : <span className={d > 0 ? 'up' : d < 0 ? 'down' : 'subtle'}>{d > 0 ? '+' : ''}{plain(d, 0)} puan</span>}</td></tr> })}
      </tbody></table></div></Card>
      <Card title="Kaç yaşında emekli olsam?"><div className="table-wrap"><table className="table"><thead><tr><th>Yaş</th><th className="n">Birikecek</th><th className="n">Karşılama</th><th className="n">Ayda harcanabilir</th></tr></thead><tbody>
        {ages.map(a => <tr key={a.age}><td>{a.planned ? <strong>{a.age}, planın</strong> : a.age}</td><td className="n">{show(a.projected)}</td><td className="n">{ratio(a.ratio)}</td><td className="n">{show(a.spend)}</td></tr>)}
      </tbody></table></div><p className="field-hint">Orta getiriyle. Harcanabilir tutar, paranın {plan.endAge} yaşına kadar yettiği en yüksek aylık harcamadır.</p></Card>
    </div>
    <Card title="Birikecek para kaç yıl yeter?"><div className="table-wrap"><table className="table"><thead><tr><th>Aylık harcama</th>{NAMES.map(n => <th key={n} className="n">{n}</th>)}</tr></thead><tbody>
      {spends.map(v => <tr key={v}><td><span className="amount">{show(v)}</span>{v === plan.monthlySpend && <small>Planın</small>}</td>{r.cases.map((c, i) => { const y = lastingYears(plan, c.projected, v, c.annual, r.months ? plan.retireAt : r.month); return <td key={i} className="n">{y === null ? 'Yeter' : `${plain(y, 1)} yıl`}</td> })}</tr>)}
    </tbody></table></div><p className="field-hint">“Yeter”, {plan.endAge} yaşına kadar bitmez demektir.</p></Card>
    {order && <Card title="Kötü yıllar başta gelirse ne olur?"><TimeChart kind="line" label="Getirilerin sırasına göre emeklilikte portföy" name="Kötü yıllar başta" format={compact}
      points={order.early.map((v, i) => ({ label: String(Math.round(monthsBetween(plan.birth, plan.retireAt) / 12) + i), value: convert(v) ?? 0, tip: <><strong>Başta {show(v)}</strong>Sonda {show(order.late[i]!)}<br />Düz {show(order.even[i]!)}<br />Emekliliğin {i}. yılı</> }))}
      others={[{ name: 'Kötü yıllar sonda', values: order.late.map(v => convert(v)) }, { name: 'Her yıl aynı', values: order.even.map(v => convert(v)) }]} />
      <p className="field-hint">Yatayda yaş. Üçünün ortalama getirisi aynı; yalnız %30’luk üç yıllık düşüşün yeri değişiyor. Düşüş başta gelince harcama ucuz satışla karşılanır{order.early.at(-1)! <= 0 && order.even.at(-1)! > 0 ? ' ve para planın sonundan önce biter' : ''}.</p></Card>}
    {past.length > 2 && <Card title="Hedefe ne kadar yaklaştın?"><TimeChart kind="line" label="Geçmiş aylarda hedefin karşılanan kısmı" name="Hiç eklemesen" format={v => '%' + plain(v, 0)}
      points={past.map(p => ({ label: shortMonth(p.month), value: (p.coast ?? 0) * 100, tip: <><strong>Hiç eklemesen {ratio(p.coast)}</strong>O gün emekli olsan {ratio(p.now)}<br />{monthName(p.month)}</> }))}
      others={[{ name: 'O gün emekli olsan', values: past.map(p => p.now === null ? null : p.now * 100) }]} />
      <p className="field-hint">Bugünkü planına göre, enflasyon düşülmüş. “Hiç eklemesen”, o aydan sonra hiç katkı yapmadan emeklilikte gerekenin ne kadarının hazır olacağıdır.</p></Card>}
    <Card title="Yıl yıl portföy"><details><summary className="link">Tabloyu aç</summary><div className="table-wrap"><table className="table"><thead><tr><th>Yaş</th>{NAMES.map(n => <th key={n} className="n">{n}</th>)}</tr></thead><tbody>
      {yearly.map(y => <tr key={y.month}><td><strong>{ageAt(y.month)}</strong><small>{monthName(y.month)}</small></td>{y.values.map((v, i) => <td key={i} className="n">{v > 0 ? show(v) : 'Bitti'}</td>)}</tr>)}
    </tbody></table></div></details></Card>
    <PhasesCard />
  </>
}
