import { useDeferredValue, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { monthName, useData, useShow } from '../app/data'
import { TimeChart } from '../components/charts'
import { AnalysisHeader, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Empty, Field, Notice, NumberInput, Stat } from '../components/ui'
import { savePlan } from '../db/repo'
import { usCpi } from '../engine/cpi'
import { histogram, quantile, shareAtLeast, simulate } from '../engine/monteCarlo'
import { shiftMonth } from '../engine/months'
import { compact, parseInput, plain } from '../engine/numbers'
import { retirement } from '../engine/retirement'
import { PhasesCard } from './PhasesCard'
import { useVolatility } from './useVolatility'

const SPECS: ReadonlyArray<Spec<'volatility' | 'inflation' | 'paths' | 'seed'>> = [
  { key: 'volatility', label: 'Yıllık oynaklık, %', kind: 'rate', empty: true, hint: 'Boşsa Risk sayfasındaki dağılımdan alınır' },
  { key: 'inflation', label: 'Yıllık dolar enflasyonu, %', kind: 'rate', signed: true, hint: 'O günün parasıyla göstermek için' },
  { key: 'paths', label: 'Kaç olası yol denensin?', kind: 'number', hint: '200 ile 20.000 arası' },
  { key: 'seed', label: 'Rastgelelik başlangıcı', kind: 'number', hint: 'Aynı sayı hep aynı sonucu verir' },
]
const SCENARIOS = ['Temkinli', 'Orta', 'İyimser', 'Risk planım'] as const
interface Trial { annual: number | null; volatility: number | null; contribution: number | null }
const NO_TRIAL: Trial = { annual: null, volatility: null, contribution: null }
const METHOD: Array<[string, string]> = [
  ['Ne yapılıyor?', 'Portföyün geleceği binlerce kez denenir. Her denemede her ay rastgele bir getiri çekilir, katkı eklenir, emeklilikte harcama düşülür.'],
  ['Aylık getiri', 'Yıllık ortalama getiri ve oynaklıktan, logaritmik normal dağılımla çekilir: büyüklüğü √12’ye bölünen oynaklık kadar oynar, ortalaması yazılan getiriyi verir.'],
  ['Kötü %5, orta, iyi %5', 'Denemeler sıralanır. Yirmi denemenin biri kötü çizginin altında, biri iyi çizginin üstünde kalır; orta çizginin iki yanında eşit sayıda deneme vardır.'],
  ['Neyi göstermez?', 'Ani çöküşlerin gerçekte daha sık ve arka arkaya gelmesini, vergiyi ve kararlarının değişmesini. Sonuç bir söz değil, aralık tahminidir.'],
]
const pct = (v: number) => '%' + plain(v * 100, v > 0 && v < 0.01 || v > 0.99 && v < 1 ? 1 : 0)
const inText = (v: number) => '%' + plain(v * 100, 1)

export default function SimulationScreen() {
  const { results, plans, unit, closeRate } = useData()
  const { show, convert } = useShow()
  const [scenario, setScenario] = useState(1), [nominal, setNominal] = useState(false), [whole, setWhole] = useState(true)
  const [sample, setSample] = useState<number | null>(null), [editing, setEditing] = useState(false), [trial, setTrial] = useState<Trial>(NO_TRIAL)
  const last = results.at(-1), plan = plans.find(p => p.id === 'retirement')

  const { own, volatility, expected: nominalReturn } = useVolatility()
  const expected = nominalReturn === null ? null : (1 + nominalReturn) / (1 + own.inflation) - 1

  // Hesap birkaç yüz milisaniye sürebilir; düğmeler beklemesin diye sonuç arkadan gelir.
  const input = useDeferredValue(useMemo(() => {
    const r = plan && retirement(results, plan, usCpi, plans)
    if (!plan || !r) return null
    const annual = trial.annual ?? (scenario < 3 ? plan.returns[scenario]! : expected ?? plan.returns[1])
    const pensionFrom = shiftMonth(plan.birth, plan.pensionAge * 12)
    const months = Math.max(r.months, r.months + Math.round((plan.endAge - Math.max(r.retireAge, r.age)) * 12))
    return {
      plan, r, annual,
      sim: simulate({
        start: r.portfolio, months, retireAt: r.months, contribution: i => trial.contribution ?? r.contributionAt(shiftMonth(r.month, i)), spend: plan.monthlySpend,
        pension: i => shiftMonth(r.month, i) >= pensionFrom ? plan.pension : 0, reserve: plan.reserve, annual, volatility: trial.volatility ?? volatility, paths: own.paths, seed: own.seed,
      }),
    }
  }, [plan, plans, results, scenario, expected, volatility, own.paths, own.seed, trial]))

  const header = <AnalysisHeader title="Simülasyon" subtitle={(nominal ? 'O günün parasıyla' : 'Bugünkü parayla') + (unit === 'TRY' && closeRate ? `; 1 dolar ${plain(closeRate, 2)} ₺` : '')}>
    {last && plan && <button className="btn btn-sm btn-secondary" onClick={() => setEditing(true)}>Varsayımlar</button>}</AnalysisHeader>
  if (!last) return <>{header}<Card><Empty title="Simülasyon için bir ay kapanışı gerekiyor">Portföyünün bugünkü değeri oradan alınır.</Empty></Card></>
  if (!plan || !input) return <>{header}<Card><Empty title="Önce emeklilik planını yaz">Ne zaman emekli olacağın ve ayda ne harcayacağın oradan alınır. <Link className="link" to="/analiz/emeklilik"><u>Emeklilik</u></Link></Empty></Card><PhasesCard /></>

  const { r, sim, annual } = input, after = r.months < sim.at.at(-1)!
  const money = (v: number, month: number) => show(nominal ? v * (1 + own.inflation) ** (month / 12) : v)
  const number = (v: number, month: number) => convert(nominal ? v * (1 + own.inflation) ** (month / 12) : v) ?? 0
  const until = whole || !r.months ? sim.at.length : sim.at.indexOf(r.months) + 1
  const at = sim.at.slice(0, until), line = (list: number[]) => at.map((m, i) => number(list[i]!, m))
  // O günün parasıyla bakarken her katkı kendi ayının enflasyonuyla büyütülür.
  const paid = sim.at.slice(0, sim.at.indexOf(r.months) + 1).map((m, i) => {
    if (!nominal) return sim.principal[i]!
    let sum = r.portfolio
    for (let k = 1; k <= m; k++) sum += (trial.contribution ?? r.contributionAt(shiftMonth(r.month, k))) * (1 + own.inflation) ** (k / 12)
    return sum
  })
  const age = (m: number) => Math.floor(r.age + m / 12 + 1e-9)
  const retiredIndex = sim.at.indexOf(r.months), example = sample === null ? null : sim.samples[sample % sim.samples.length]!
  const bars = histogram(sim.retired)
  const levels = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5].map(k => plan.monthlySpend * k)
  const checks = [0, 36, 72, 108, r.months, sim.at.at(-1)!].filter((v, i, l) => v >= 0 && l.indexOf(v) === i).sort((a, b) => a - b).flatMap(m => { const i = sim.at.findIndex(x => x >= m); return i < 0 ? [] : [{ m: sim.at[i]!, i }] })
  return <>
    {header}
    <div className="controls">
      <div className="segmented" role="group" aria-label="Getiri varsayımı">{SCENARIOS.map((n, i) => (i < 3 || expected !== null) && <button key={n} type="button" aria-pressed={scenario === i} onClick={() => setScenario(i)}>{n}</button>)}</div>
      <div className="segmented" role="group" aria-label="Paranın değeri"><button type="button" aria-pressed={!nominal} onClick={() => setNominal(false)}>Bugünkü para</button><button type="button" aria-pressed={nominal} onClick={() => setNominal(true)}>O günün parası</button></div>
    </div>
    <Card title={after ? `Paran ${plan.endAge} yaşına kadar yeter mi?` : 'Emeklilikte ne kadar olur?'}>
      <div className="stat">{after ? `${pct(sim.success)} olasılıkla yeter` : money(sim.p50.at(-1)!, r.months)}</div>
      <p className="muted">{plain(own.paths)} olası gelecek denendi. Yıllık getiri ortalama {inText(annual)}, oynaklık {inText(trial.volatility ?? volatility)}; {monthName(plan.retireAt)} sonrasında ayda {show(plan.monthlySpend)} harcanıyor.</p>
    </Card>
    <Card title="Olası yollar" action={r.months > 0 && after && <div className="segmented" role="group" aria-label="Grafiğin aralığı"><button type="button" aria-pressed={whole} onClick={() => setWhole(true)}>Bütün plan</button><button type="button" aria-pressed={!whole} onClick={() => setWhole(false)}>Emekliliğe kadar</button></div>}>
      <TimeChart kind="line" label="Portföyün olası yolları" name="Orta sonuç" format={compact} height={280}
        points={at.map((m, i) => ({ label: shiftMonth(r.month, m).slice(0, m === r.months && m % 12 ? 7 : 4), value: number(sim.p50[i]!, m), tip: <><strong>{money(sim.p50[i]!, m)}</strong>İyi %5: {money(sim.p95[i]!, m)}<br />Kötü %5: {money(sim.p5[i]!, m)}<br />{example && <>Örnek yol: {money(example[i]!, m)}<br /></>}{age(m)} yaş, {monthName(shiftMonth(r.month, m))}</> }))}
        bands={[{ name: '10 sonuçtan 9’u', low: line(sim.p5), high: line(sim.p95) }, { name: 'Sonuçların yarısı', low: line(sim.p25), high: line(sim.p75) }]}
        others={[{ name: 'Yatırdığın para', values: at.map((_, i) => paid[i] === undefined ? null : convert(paid[i]!)) }, ...example ? [{ name: 'Örnek yol', values: line(example) }] : []]}
        marks={whole && r.months > 0 && after ? [{ index: retiredIndex, label: 'Emeklilik' }] : []} />
      <div className="controls"><button className="btn btn-sm btn-secondary" onClick={() => setSample(s => (s ?? -1) + 1)}>{example ? 'Başka bir örnek yol' : 'Örnek bir yol göster'}</button>{example && <button className="btn btn-sm btn-ghost" onClick={() => setSample(null)}>Örneği kaldır</button>}</div>
    </Card>
    {r.months > 0 && <>
      <div className="grid grid-3">
        <Stat label="Kötü %5" hint="Emeklilikte; yirmi yolun biri bunun altında kalır">{money(sim.p5[retiredIndex]!, r.months)}</Stat>
        <Stat label="Orta sonuç" hint="Yarısı altında, yarısı üstünde">{money(sim.p50[retiredIndex]!, r.months)}</Stat>
        <Stat label="İyi %5" hint="Yirmi yolun biri bunu aşar">{money(sim.p95[retiredIndex]!, r.months)}</Stat>
      </div>
      <Card title="Emeklilikte portföyün ne kadar olur?"><TimeChart kind="bars" neutral label="Emeklilik ayındaki portföyün dağılımı" format={v => '%' + plain(v, 0)} height={200}
        points={bars.map((b, i) => ({ label: compact(number(b.from, r.months)) + (i === bars.length - 1 ? '+' : ''), value: b.share * 100, tip: <><strong>{inText(b.share)}</strong>{money(b.from, r.months)}{b.to === Infinity ? ' ve üstü' : ` ile ${money(b.to, r.months)} arası`}</> }))} />
        <p className="field-hint">Yatayda emeklilik ayındaki portföy, dikeyde o aralığa düşen yolların payı. Gereken {money(r.cases[1].required, r.months)}: yolların {pct(shareAtLeast(sim.retired, r.cases[1].required))} kadarı buna ulaşıyor.</p></Card>
    </>}
    <Card title="Kontrol noktaları"><div className="table-wrap"><table className="table"><thead><tr><th>Ne zaman</th><th className="n">Kötü %5</th><th className="n">Orta</th><th className="n">İyi %5</th></tr></thead>
      <tbody>{checks.map(({ m, i }) => <tr key={m}><td><strong>{m === 0 ? 'Bugün' : m === r.months ? 'Emeklilik' : m === sim.at.at(-1) ? 'Planın sonu' : `${plain(m / 12, 1)} yıl sonra`}</strong><small>{monthName(shiftMonth(r.month, m))}, {age(m)} yaş</small></td><td className="n">{money(sim.p5[i]!, m)}</td><td className="n">{money(sim.p50[i]!, m)}</td><td className="n">{money(sim.p95[i]!, m)}</td></tr>)}</tbody></table></div>
      <p className="field-hint">Ay sonundaki portföy gerçekten kötü çizginin altına düşerse planı gözden geçirme zamanıdır.</p></Card>
    {after && <div className="grid grid-wide">
      <Card title="Hangi yaşa kadar yeter?"><TimeChart kind="line" label="Yaşa göre paranın yetme olasılığı" format={v => '%' + plain(v, 0)} range={[0, 100]} height={200}
        points={sim.at.slice(retiredIndex).map((m, i) => { const alive = sim.alive[retiredIndex + i]!; return { label: String(age(m)), value: alive * 100, tip: <><strong>{pct(alive)}</strong>{age(m)} yaşında para bitmemiş</> } })} />
        <p className="field-hint">Yatayda yaş, dikeyde parası bitmemiş yolların payı.</p></Card>
      <Card title="Ayda ne kadar harcanabilir?"><div className="table-wrap"><table className="table">
        <thead><tr><th>Aylık harcama</th><th className="n">{plan.endAge} yaşına yetme olasılığı</th></tr></thead>
        <tbody>{levels.map(v => <tr key={v}><td><span className="amount">{show(v)}</span>{v === plan.monthlySpend && <small>Planın</small>}</td><td className="n">{pct(shareAtLeast(sim.spendable, v))}</td></tr>)}</tbody>
      </table></div><p className="field-hint">%90 olasılıkla yetsin istersen ayda en çok {show(quantile(sim.spendable, 0.1))}, %75 için {show(quantile(sim.spendable, 0.25))} harcayabilirsin.</p></Card>
    </div>}
    {r.months >= 12 && <Card title="Yolda neler yaşanabilir?"><div className="table-wrap"><table className="table"><tbody>{([
      ['Yatırdığından azla emekli olmak', `Yatırdığın toplam ${show(sim.principal[retiredIndex]!)}`, pct(sim.belowPrincipal)],
      ['En derin düşüş, ortalama', 'Emekliliğe kadar, katkılar sayılmadan', pct(sim.drawdown.average)],
      ['En derin düşüş, orta sonuç', 'Yolların yarısında daha az', pct(sim.drawdown.median)],
      ['En derin düşüş, en kötü yol', `${plain(own.paths)} yolun en kötüsü; daha kötüsü de olabilir`, pct(sim.drawdown.worst)],
      ['Kayıpla kapanan yıl sayısı', `${plain(Math.floor(r.months / 12))} yılda, ortalama; enflasyon düşülünce eksi kalan yıllar`, plain(sim.badYears.average, 1)],
      ['En az bir kayıp yılı', 'Olasılık', pct(sim.badYears.any)], ['Beş ya da daha çok kayıp yılı', 'Olasılık', pct(sim.badYears.five)],
    ]).map(([label, hint, value]) => <tr key={label}><td><strong>{label}</strong><small>{hint}</small></td><td className="n">{value}</td></tr>)}</tbody></table></div></Card>}
    <TrialCard key={unit} base={{ annual: scenario < 3 ? plan.returns[scenario]! : expected ?? plan.returns[1], volatility, contribution: r.contribution }} onApply={setTrial} active={trial !== NO_TRIAL} />
    <PhasesCard />
    <Card title="Nasıl hesaplanıyor?"><details><summary className="link">Hesabı göster</summary><div className="table-wrap"><table className="table"><tbody>{METHOD.map(([name, text]) => <tr key={name}><td><strong>{name}</strong><small>{text}</small></td></tr>)}</tbody></table></div></details></Card>
    {editing && <PlanDialog title="Simülasyon varsayımları" specs={SPECS} initial={own} onClose={() => setEditing(false)} note={own.volatility === null ? `Şu an kullanılan oynaklık ${inText(volatility)}. Getiriler emeklilik planından gelir.` : 'Getiriler emeklilik planından gelir.'}
      onSave={v => savePlan({ ...own, ...v as Pick<typeof own, 'volatility' | 'inflation' | 'paths' | 'seed'>, updatedAt: Date.now() })} />}
  </>
}

/** Planı değiştirmeden simülasyonu başka sayılarla çalıştırır. */
function TrialCard({ base, onApply, active }: { base: { annual: number; volatility: number; contribution: number }; onApply: (t: Trial) => void; active: boolean }) {
  const { unit, closeRate } = useData(), { show } = useShow(), [text, setText] = useState({ annual: '', volatility: '', contribution: '' })
  const read = (key: keyof typeof text, turn: (v: number) => number) => { if (!text[key].trim()) return null; const v = parseInput(text[key]); return v === null ? NaN : turn(v) }
  const next: Trial = { annual: read('annual', v => v / 100), volatility: read('volatility', v => v / 100), contribution: read('contribution', v => unit === 'TRY' ? v / (closeRate ?? NaN) : v) }
  const bad = Object.values(next).some(Number.isNaN) || next.annual !== null && Math.abs(next.annual) > 0.5 || next.volatility !== null && (next.volatility < 0 || next.volatility > 3) || next.contribution !== null && next.contribution < 0
  const field = (key: keyof typeof text, label: string, hint: string) => <Field label={label} hint={hint}>{id => <NumberInput id={id} signed={key === 'annual'} value={text[key]} onChange={v => setText(t => ({ ...t, [key]: v }))} />}</Field>
  return <Card title="Başka sayılarla dene">
    <div className="form-grid spaced wide">{field('annual', 'Yıllık getiri, enflasyon düşülmüş, %', `Boşsa ${inText(base.annual)}`)}{field('volatility', 'Yıllık oynaklık denemesi, %', `Boşsa ${inText(base.volatility)}`)}{field('contribution', `Aylık katkı, ${unit === 'TRY' ? '₺' : '$'}`, `Boşsa ${show(base.contribution)}`)}</div>
    {bad && <Notice kind="error">Getiri −50 ile 50, oynaklık 0 ile 300 arasında olmalı; katkı eksi olamaz.</Notice>}
    <div className="controls"><button className="btn btn-sm btn-primary" disabled={bad} onClick={() => onApply(Object.values(next).every(v => v === null) ? NO_TRIAL : next)}>Yeniden hesapla</button>
      {active && <button className="btn btn-sm btn-ghost" onClick={() => { setText({ annual: '', volatility: '', contribution: '' }); onApply(NO_TRIAL) }}>Plana dön</button>}</div>
    <p className="field-hint">{active ? 'Sayfadaki sonuçlar denediğin sayılarla. ' : ''}Planın değişmez, kayıtlarına dokunmaz.</p></Card>
}
