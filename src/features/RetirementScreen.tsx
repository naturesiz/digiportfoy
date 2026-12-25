import { useState } from 'react'
import { monthName, useData } from '../app/data'
import { Matrix, TimeChart } from '../components/charts'
import { AnalysisHeader, FromFile, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Empty, FoldCard } from '../components/ui'
import { savePlan } from '../db/repo'
import { monthsBetween } from '../engine/finance'
import { shiftMonth } from '../engine/months'
import { compact, plain, share } from '../engine/numbers'
import { pacesOf } from '../engine/phases'
import type { Plan, RetirementPlan } from '../engine/plans'
import { lastingYears, reaches, retireAges, returnOrder, sensitivities, spendReturnGrid, wealthMonths, wealthPath, type RetirementCase } from '../engine/retirement'
import { ReadinessCard } from './LifeCards'
import { LifePlan } from './LifePlan'
import { PhasesCard } from './PhasesCard'
import { lifeMonth, PACES, useLife, useLifeMoney, useLifeSimulation, type Life } from './useLife'
import { InflationAverages, MonthsTable, OwnScenario, SegmentsTable } from './WealthCards'

type Key = Exclude<keyof RetirementPlan, 'id' | 'returns' | 'workReturns' | 'savingFactors' | 'updatedAt'> | 'low' | 'mid' | 'high' | 'workLow' | 'workMid' | 'workHigh' | 'lessSaving' | 'moreSaving'
const SPECS: ReadonlyArray<Spec<Key>> = [
  { key: 'birth', label: 'Doğum ayı', kind: 'month' }, { key: 'retireAt', label: 'Emeklilik ayı', kind: 'month', hint: 'Maaş ve katkı bu ayda biter' },
  { key: 'endAge', label: 'Plan kaç yaşına kadar?', kind: 'number' },
  { key: 'monthlySpend', label: 'Emeklilikte aylık harcama, $', kind: 'number', hint: 'Bugünkü dolarla, kira dahil' },
  { key: 'homeSpend', label: 'Evin olursa aylık harcama, $', kind: 'number', empty: true, hint: 'Kira ve taksit hariç; boşsa yukarıdakinden kira düşülür' },
  { key: 'contribution', label: 'Aylık katkı, $', kind: 'number', empty: true, hint: 'Boşsa son 24 ayın ortalaması; katkı evresi varsa o geçerli' },
  { key: 'workLow', label: 'Emekliliğe kadar temkinli getiri, %', kind: 'rate', signed: true, hint: 'Yıllık, enflasyon ve masraf düşülmüş' }, { key: 'workMid', label: 'Emekliliğe kadar orta getiri, %', kind: 'rate', signed: true },
  { key: 'workHigh', label: 'Emekliliğe kadar iyimser getiri, %', kind: 'rate', signed: true },
  { key: 'low', label: 'Emeklilikte temkinli getiri, %', kind: 'rate', signed: true, hint: 'Yıllık, enflasyon ve masraf düşülmüş' }, { key: 'mid', label: 'Emeklilikte orta getiri, %', kind: 'rate', signed: true },
  { key: 'high', label: 'Emeklilikte iyimser getiri, %', kind: 'rate', signed: true },
  { key: 'lessSaving', label: 'Temkinli durumda katkı, %', kind: 'rate', hint: '100, katkının aynısı' }, { key: 'moreSaving', label: 'İyimser durumda katkı, %', kind: 'rate', hint: '100, katkının aynısı' },
  { key: 'pension', label: 'Aylık emekli maaşı, $', kind: 'number', hint: 'Yoksa 0' }, { key: 'pensionAge', label: 'Emekli maaşı yaşı', kind: 'number' },
  { key: 'reserve', label: 'Sonda kalsın istenen, $', kind: 'number', hint: 'Yoksa 0' },
]
/** Üç sayfanın da kullandığı emeklilik varsayımları. */
export function RetirementDialog({ plan, plans, onClose }: { plan?: RetirementPlan; plans: Plan[]; onClose: () => void }) {
  const paces = plan && pacesOf(plan, plans)
  const initial: Partial<Record<Key, string | number | null>> = plan && paces ? {
    birth: plan.birth, retireAt: plan.retireAt, endAge: plan.endAge, monthlySpend: plan.monthlySpend, homeSpend: plan.homeSpend ?? null, contribution: plan.contribution, pension: plan.pension, pensionAge: plan.pensionAge, reserve: plan.reserve,
    low: plan.returns[0], mid: plan.returns[1], high: plan.returns[2], workLow: paces[0].work, workMid: paces[1].work, workHigh: paces[2].work, lessSaving: paces[0].saving, moreSaving: paces[2].saving,
  } : { endAge: 90, low: 0.01, mid: 0.02, high: 0.03, workLow: 0.02, workMid: 0.04, workHigh: 0.06, lessSaving: 1, moreSaving: 1, pension: 0, pensionAge: 65, reserve: 0 }
  return <PlanDialog title="Emeklilik planı" specs={SPECS} onClose={onClose} initial={initial} note="Emeklilik, Ev ve Simülasyon sayfaları bu varsayımlarla hesaplar."
    onSave={({ low, mid, high, workLow, workMid, workHigh, lessSaving, moreSaving, ...v }) => savePlan({ id: 'retirement', ...v, returns: [low, mid, high], workReturns: [workLow, workMid, workHigh], savingFactors: [lessSaving, moreSaving], updatedAt: Date.now() })} />
}

/** Yol haritasındaki portföy eşikleri, dolar. */
const LIMITS = [100_000, 250_000, 500_000, 1_000_000, 2_000_000, 5_000_000]
const ratio = (v: number | null) => v === null ? '–' : '%' + plain(v * 100, 0)

export default function RetirementScreen() {
  const { results, plans, unit, closeRate } = useData()
  const [editing, setEditing] = useState(false)
  const plan = plans.find(p => p.id === 'retirement'), life = useLife(), { result: sim } = useLifeSimulation(life)
  return <>
    <AnalysisHeader title="Emeklilik" subtitle={'Para yetecek mi?' + (unit === 'TRY' && closeRate ? ` 1 dolar ${plain(closeRate, 2)} ₺` : '')}>{results.length > 0 && <button className={'btn btn-sm ' + (plan ? 'btn-secondary' : 'btn-primary')} onClick={() => setEditing(true)}>{plan ? 'Planı değiştir' : 'Planı yaz'}</button>}</AnalysisHeader>
    {!results.length ? <Card><Empty title="Emeklilik için bir ay kapanışı gerekiyor">Portföyünün bugünkü değeri oradan alınır.</Empty></Card>
      : !plan || !life ? <Card><Empty title="Emeklilik planı yazılmamış">Ne zaman emekli olmak ve ayda ne kadar harcamak istediğini yaz; paranın yetip yetmediği burada çıksın. <FromFile /></Empty></Card>
        : <><LifePlan life={life} sim={sim} page="emeklilik" onEdit={() => setEditing(true)} /><Details life={life} /></>}
    {editing && <RetirementDialog plan={plan} plans={plans} onClose={() => setEditing(false)} />}
  </>
}

function Details({ life }: { life: Life }) {
  const { loans, unit } = useData(), { money, number } = useLifeMoney(life)
  const { now: { plan, r }, which, side, pace, option } = life, c = r.cases[which]!, name = PACES[which]!.toLocaleLowerCase('tr-TR')
  const ageAt = (m: string) => plain(Math.floor(monthsBetween(plan.birth, m) / 12), 0), months = wealthMonths(r, plan, pace), at = (m: string) => monthsBetween(r.month, m)
  const paths = r.paces.map(p => wealthPath(r, plan, p)), longest = paths.toSorted((a, b) => b.length - a.length)[0]!, out = paths[which]!.at(-1)!
  const events = ([
    ...LIMITS.filter(v => v > r.portfolio).flatMap(v => { const m = reaches(months, v); return m ? [[m, `Portföy ${money(v, at(m))} olur`, '']] : [] }),
    ...side && option ? [[option.month, 'Ev alınır', `Peşinat ${money(side.r.extraAt!(option.month, false) * -1, option.index)}`], ...side.at(option.index).debt > 0.5 ? [[shiftMonth(option.month, life.house!.loanMonths), 'Ev kredisi biter', 'Taksit bundan sonra portföyde kalır']] : []] : [],
    ...loans.map(l => [l.closed ?? shiftMonth(l.month, l.months), `${l.name} biter`, 'Taksiti yatırıma ayıracaksan katkı evresi ekle']).filter(e => e[0]! > r.month),
    [plan.retireAt, 'Emeklilik; maaş ve katkı biter', `Birikecek ${money(c.projected, r.months)}, gereken ${money(c.required, r.months)}`],
    ...plan.pension > 0 ? [[shiftMonth(plan.birth, plan.pensionAge * 12), 'Emekli maaşı başlar', `Ayda ${money(plan.pension)}`]] : [],
    [out.month, out.value <= 0 ? 'Para biter' : 'Planın sonu', out.value <= 0 ? '' : `${money(out.value, at(out.month))} kalır`],
  ] as Array<[string, string, string]>).filter(e => e[0] >= r.month).sort((a, b) => a[0].localeCompare(b[0]))
  const grid = spendReturnGrid(plan, r), ages = retireAges(plan, r), order = returnOrder(plan, r), changes = sensitivities(plan, r), mid = r.cases[1].ratio
  const spends = [0.6, 0.8, 1, 1.2, 1.4, 1.6].map(k => plan.monthlySpend * k)
  const strongest = changes.reduce((a, b) => (a.ratio ?? 9) <= (b.ratio ?? 9) ? a : b), lasting = lastingYears(plan, c.projected, plan.monthlySpend, c.annual, r.months ? plan.retireAt : r.month, r.extraAt)
  return <>
    <div className="grid grid-wide">
      <Card title="Temkinli, orta ve iyimser"><div className="table-wrap"><table className="table">
        <thead><tr><th />{PACES.map((n, i) => <th key={n} className="n">{i === which ? <strong>{n}</strong> : n}</th>)}</tr></thead>
        <tbody>{([
          ['Karşılama', 'Birikecek ÷ gereken', x => x.ratio === null ? '–' : share(x.ratio, 0)],
          ['Birikecek', monthName(plan.retireAt), x => money(x.projected, r.months)], ['Gereken', `Ayda ${money(plan.monthlySpend)}, ${plan.endAge} yaşına kadar`, x => money(x.required, r.months)],
          ['Gereken aylık katkı', `Hedefi tam tutturmak için; şimdi ${money(r.contribution)}`, x => x.contribution === null ? '–' : money(x.contribution)],
          ['Hiç eklemesen', life.side ? 'Ev almadan, bugünkü portföyle' : 'Bugünkü portföy tek başına', (_, i) => { const own = life.base.r.cases[i]!.coast; return own === null ? '–' : share(own, 0) }],
          ['Bugün emekli olsan gereken', 'Aynı harcamayla', x => money(x.requiredNow)],
        ] as Array<[string, string, (c: RetirementCase, i: number) => string]>).map(([label, hint, value]) => <tr key={label}><td><strong>{label}</strong><small>{hint}</small></td>{r.cases.map((x, i) => <td key={i} className="n">{value(x, i)}</td>)}</tr>)}</tbody>
      </table></div>
        <p className="field-hint">Getiri olmasa bugünkü portföy hedef harcamaya {plain(Math.max(0, r.portfolio) / (plan.monthlySpend * 12), 1)} yıl{r.expenses ? `, son 12 ayın giderine ${plain(Math.max(0, r.portfolio) / r.expenses, 1)} yıl` : ''} yeter.</p></Card>
      <Card title="Yol haritası"><div className="table-wrap"><table className="table"><tbody>{events.map(([m, label, hint]) => <tr key={m + label}><td><strong>{label}</strong>{hint && <small>{hint}</small>}</td><td className="n">{monthName(m)}<small>{ageAt(m)} yaş</small></td></tr>)}</tbody></table></div></Card>
    </div>
    <PhasesCard />
    <ReadinessCard plan={plan} r={r} alone={life.base} />
    <FoldCard title="Bir şey değişirse" hint={`En çok zorlayan: ${strongest.label.toLocaleLowerCase('tr-TR')}, karşılama ${ratio(mid)} yerine ${ratio(strongest.ratio)}`}><div className="table-wrap"><table className="table"><thead><tr><th>Değişiklik</th><th className="n">Karşılama</th><th className="n">Fark</th></tr></thead><tbody>
      <tr><td><strong>Planın, orta</strong></td><td className="n">{ratio(mid)}</td><td className="n">–</td></tr>
      {changes.map(x => { const d = x.ratio === null || mid === null ? null : Math.round(x.ratio * 100) - Math.round(mid * 100)
        return <tr key={x.label}><td>{x.label}</td><td className="n">{ratio(x.ratio)}</td><td className="n">{d === null ? '–' : <span className={d > 0 ? 'up' : d < 0 ? 'down' : 'subtle'}>{d > 0 ? '+' : ''}{plain(d, 0)} puan</span>}</td></tr> })}
    </tbody></table></div></FoldCard>
    <FoldCard title="Kendi senaryon" hint="Katkıyı, harcamayı, getiriyi ve yaşı planını bozmadan dene"><OwnScenario key={unit} plan={plan} r={r} pace={pace} /></FoldCard>
    {ages.length > 0 && <FoldCard title="Kaç yaşında emekli olsam?" hint={`${ages[0]!.age} ile ${ages.at(-1)!.age} yaş arası, yan yana`}><div className="table-wrap"><table className="table"><thead><tr><th>Yaş</th><th className="n">Birikecek</th><th className="n">Karşılama</th><th className="n">Ayda harcanabilir</th></tr></thead><tbody>
      {ages.map(a => <tr key={a.age}><td>{a.planned ? <strong>{a.age}, planın</strong> : a.age}</td><td className="n">{money(a.projected, Math.max(0, at(a.month)))}</td><td className="n">{ratio(a.ratio)}</td><td className="n">{money(a.spend)}</td></tr>)}
    </tbody></table></div><p className="field-hint">Orta durumla. Harcanabilir tutar bugünkü parayladır ve {plan.endAge} yaşına kadar yeten en yüksek aylık harcamadır.</p></FoldCard>}
    <FoldCard title="Birikecek para kaç yıl yeter?" hint={lasting === null ? `Ayda ${money(plan.monthlySpend)} ile ${plan.endAge} yaşına kadar bitmiyor` : `Ayda ${money(plan.monthlySpend)} ile ${plain(lasting, 1)} yıl`}><div className="table-wrap"><table className="table"><thead><tr><th>Aylık harcama</th>{PACES.map(n => <th key={n} className="n">{n}</th>)}</tr></thead><tbody>
      {spends.map(v => <tr key={v}><td><span className="amount">{money(v)}</span>{v === plan.monthlySpend && <small>Planın</small>}</td>{r.cases.map((x, i) => { const y = lastingYears(plan, x.projected, v, x.annual, r.months ? plan.retireAt : r.month, r.extraAt); return <td key={i} className="n">{y === null ? 'Yeter' : `${plain(y, 1)} yıl`}</td> })}</tr>)}
    </tbody></table></div><p className="field-hint">“Yeter”, {plan.endAge} yaşına kadar bitmez demektir. %4 kuralı bu paradan ayda {money(Math.max(0, c.projected) * 0.04 / 12)} çektirir; 30 yıllık emeklilikler için kaba bir ölçüdür.</p></FoldCard>
    <FoldCard title="Hangi harcama ve getiride para yeter?" hint="Harcama ve getiri birlikte değişince karşılama"><Matrix label="Aylık harcama ve yıllık getiriye göre karşılama oranı" corner="Aylık harcama / getiri farkı"
      columns={grid.changes.map(v => ({ text: v ? `${v > 0 ? '+' : '−'}${plain(Math.abs(v * 100), 1)}` : 'Planın', current: v === 0 }))}
      rows={grid.spends.map((v, i) => ({ text: money(v), current: i === 3, cells: grid.ratio[i]!.map(x => ({ text: ratio(x), tone: x === null ? 1 : (x - 1) * 2.5 })) }))} />
      <p className="field-hint">Sütunlar orta getirinin kaç puan altı ve üstü. %100 ve üstü yeter.</p></FoldCard>
    {order && <FoldCard title="Kötü yıllar başta gelirse ne olur?" hint={order.early.at(-1)! <= 0 ? order.even.at(-1)! > 0 ? 'Para planın sonundan önce biter' : 'Para zaten yetmiyor' : `Sonda ${money(order.even.at(-1)!)} yerine ${money(order.early.at(-1)!)} kalır`}><TimeChart kind="line" label="Getirilerin sırasına göre emeklilikte portföy" name="Kötü yıllar başta" format={compact}
      points={order.early.map((v, i) => ({ label: String(Math.round(monthsBetween(plan.birth, plan.retireAt) / 12) + i), value: number(v), tip: <><strong>Başta {money(v)}</strong>Sonda {money(order.late[i]!)}<br />Düz {money(order.even[i]!)}<br />Emekliliğin {i}. yılı</> }))}
      others={[{ name: 'Kötü yıllar sonda', values: order.late.map(v => number(v)) }, { name: 'Her yıl aynı', values: order.even.map(v => number(v)) }]} />
      <p className="field-hint">Yatayda yaş, orta durumla, bugünkü parayla. Üçünün ortalama getirisi aynı; yalnız %30’luk üç yıllık düşüşün yeri değişiyor.</p></FoldCard>}
    <FoldCard title="Evre evre plan" hint={`Her dönemde ne eklenir, ne kazanılır; ${name} durumla`}><SegmentsTable plan={plan} months={months} /></FoldCard>
    <FoldCard title="Ay ay ve yıl yıl portföy" hint={`${lifeMonth(life, 1).slice(0, 4)} ile ${out.month.slice(0, 4)} arası bütün aylar`}><MonthsTable plan={plan} life={life} months={months} />
      <div className="table-wrap section-gap"><table className="table"><thead><tr><th>Yaş</th>{PACES.map(n => <th key={n} className="n">{n}</th>)}</tr></thead><tbody>
        {longest.map((y, i) => <tr key={y.month}><td><strong>{ageAt(y.month)}</strong><small>{monthName(y.month)}</small></td>{paths.map((list, k) => { const v = list[i]?.value ?? 0; return <td key={k} className="n">{v > 0 ? money(v, at(y.month)) : 'Bitti'}</td> })}</tr>)}
      </tbody></table></div></FoldCard>
    <FoldCard title="Dolar enflasyonu uzun vadede" hint="Plandaki enflasyon varsayımını tartmak için"><InflationAverages from={r.month} /></FoldCard>
  </>
}
