import { useState } from 'react'
import { monthName, useData, useShow } from '../app/data'
import { TimeChart } from '../components/charts'
import { AnalysisHeader, FromFile, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Empty, Stat } from '../components/ui'
import { savePlan } from '../db/repo'
import { usCpi } from '../engine/cpi'
import { compact, plain } from '../engine/numbers'
import type { RetirementPlan } from '../engine/plans'
import { retirement, wealthPath, type RetirementCase } from '../engine/retirement'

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
const NAMES = ['Temkinli', 'Orta', 'İyimser']

export default function RetirementScreen() {
  const { results, plans, unit, closeRate } = useData()
  const { show, convert } = useShow()
  const [editing, setEditing] = useState(false)
  const plan = plans.find(p => p.id === 'retirement'), r = plan && retirement(results, plan, usCpi)
  const start = <button className={'btn btn-sm ' + (plan ? 'btn-secondary' : 'btn-primary')} onClick={() => setEditing(true)}>{plan ? 'Planı değiştir' : 'Planı yaz'}</button>
  const paths = plan && r ? plan.returns.map(annual => wealthPath(r, plan, annual)) : null
  const longest = paths?.toSorted((a, b) => b.length - a.length)[0] ?? []
  const main = r?.cases[1]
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
          <Stat label="Hesaba giren aylık katkı" hint={plan.contribution === null ? 'Son 24 ayın ortalaması' : 'Planda yazdığın'}>{show(r.contribution)}</Stat>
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
          points={longest.map((p, i) => ({ label: p.month.slice(0, 4), value: convert(paths[1]![i]?.value ?? 0) ?? 0, tip: <><strong>{show(paths[1]![i]?.value ?? 0)}</strong>Temkinli {show(paths[0]![i]?.value ?? 0)}<br />İyimser {show(paths[2]![i]?.value ?? 0)}<br />{monthName(p.month)}</> }))} />
          <p className="field-hint">{NAMES.map((n, i) => { const end = paths[i]!.at(-1)!; return end.value <= 0 ? `${n}: para ${monthName(end.month)} biter.` : `${n}: ${plan.endAge} yaşında ${show(end.value)} kalır.` }).join(' ')}</p></Card>
        {main.contribution !== null && main.contribution > r.contribution && <p className="muted">Orta varsayımda ayda {show(main.contribution - r.contribution)} daha eklersen hedefe ulaşırsın.</p>}
      </>}
    {editing && <PlanDialog title="Emeklilik planı" specs={SPECS} onClose={() => setEditing(false)}
      initial={plan ? { ...plan, low: plan.returns[0], mid: plan.returns[1], high: plan.returns[2] } : { endAge: 90, low: 0.01, mid: 0.02, high: 0.03, pension: 0, pensionAge: 65, reserve: 0 }}
      onSave={({ low, mid, high, ...v }) => savePlan({ id: 'retirement', ...v, returns: [low, mid, high], updatedAt: Date.now() })} />}
  </>
}
