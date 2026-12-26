import { useState } from 'react'
import { Link } from 'react-router-dom'
import { monthName, useData, useShow } from '../app/data'
import { TimeChart } from '../components/charts'
import { AnalysisHeader, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Empty, Field, FoldCard, Notice, NumberInput, Stat } from '../components/ui'
import { savePlan } from '../db/repo'
import { histogram, quantile, shareAtLeast } from '../engine/monteCarlo'
import { compact, parseInput, plain } from '../engine/numbers'
import type { Pace } from '../engine/phases'
import { LifePlan } from './LifePlan'
import { PhasesCard } from './PhasesCard'
import { lifeMonth, useLife, useLifeMoney, useLifeSimulation, type Life, type LifeSimulation, type Trial } from './useLife'
import { useVolatility } from './useVolatility'

const SPECS: ReadonlyArray<Spec<'volatility' | 'inflation' | 'paths' | 'seed'>> = [
  { key: 'volatility', label: 'Yıllık oynaklık, %', kind: 'rate', empty: true, hint: 'Boşsa Risk sayfasındaki dağılımdan alınır' },
  { key: 'inflation', label: 'Yıllık dolar enflasyonu, %', kind: 'rate', signed: true, hint: 'O günün parasıyla göstermek için' },
  { key: 'paths', label: 'Kaç olası yol denensin?', kind: 'number', hint: '200 ile 20.000 arası' },
  { key: 'seed', label: 'Rastgelelik başlangıcı', kind: 'number', hint: 'Aynı sayı hep aynı sonucu verir' },
]
const NO_TRIAL: Trial = { annual: null, volatility: null, contribution: null }
const METHOD: Array<[string, string]> = [
  ['Ne yapılıyor?', 'Portföyün geleceği binlerce kez denenir. Her denemede her ay rastgele bir getiri çekilir, katkı eklenir, emeklilikte harcama düşülür. Ev alınıyorsa peşinat ve taksit de aynı yoldan çıkar.'],
  ['Aylık getiri', 'Yıllık ortalama getiri ve oynaklıktan, logaritmik normal dağılımla çekilir: büyüklüğü √12’ye bölünen oynaklık kadar oynar, ortalaması yazılan getiriyi verir.'],
  ['Kötü %5, orta, iyi %5', 'Denemeler sıralanır. Yirmi denemenin biri kötü çizginin altında, biri iyi çizginin üstünde kalır; orta çizginin iki yanında eşit sayıda deneme vardır.'],
  ['Neyi göstermez?', 'Ani çöküşlerin gerçekte daha sık ve arka arkaya gelmesini, vergiyi ve kararlarının değişmesini. Sonuç bir söz değil, aralık tahminidir.'],
]
const pct = (v: number) => '%' + plain(v * 100, v > 0 && v < 0.01 || v > 0.99 && v < 1 ? 1 : 0)
const inText = (v: number) => '%' + plain(v * 100, 1)

export default function SimulationScreen() {
  const { results, plans, unit, closeRate } = useData()
  const [sample, setSample] = useState<number | null>(null), [editing, setEditing] = useState(false), [trial, setTrial] = useState<Trial>(NO_TRIAL)
  const last = results.at(-1), plan = plans.find(p => p.id === 'retirement')
  const life = useLife({ trial }), { result: sim, volatility, own } = useLifeSimulation(life, trial.volatility), { volatility: usual, expected } = useVolatility(), { number, money, factor } = useLifeMoney(life), { convert } = useShow()
  const header = <AnalysisHeader title="Simülasyon" subtitle={'Piyasa dalgalanırsa plan dayanır mı?' + (unit === 'TRY' && closeRate ? ` 1 dolar ${plain(closeRate, 2)} ₺` : '')}>
    {last && plan && <button className="btn btn-sm btn-secondary" onClick={() => setEditing(true)}>Varsayımlar</button>}</AnalysisHeader>
  if (!last) return <>{header}<Card><Empty title="Simülasyon için bir ay kapanışı gerekiyor">Portföyünün bugünkü değeri oradan alınır.</Empty></Card></>
  if (!plan || !life) return <>{header}<Card><Empty title="Önce emeklilik planını yaz">Ne zaman emekli olacağın ve ayda ne harcayacağın oradan alınır. <Link className="link" to="/analiz/emeklilik"><u>Emeklilik</u></Link></Empty></Card><PhasesCard /></>
  const active = trial !== NO_TRIAL, example = sample === null || !sim ? null : sim.now.samples[sample % sim.now.samples.length]!
  // O günün parasıyla bakarken yatırılan her tutar kendi ayının parasıyla toplanır.
  const { r } = life.now, paid = [Math.max(0, r.portfolio)], shown = sim?.life === life ? sim : null
  for (let i = 1; i <= r.months; i++) paid.push(Math.max(0, paid[i - 1]! + (r.contributionAt(lifeMonth(life, i)) * life.pace.saving + (r.extraAt?.(lifeMonth(life, i), false) ?? 0)) * factor(i)))
  const lines = (at: number[]) => ({
    others: shown ? [{ name: 'Yatırdığın para', values: at.map(i => i <= r.months ? convert(paid[i]!) : null) }, ...example ? [{ name: 'Örnek yol', values: at.map(i => number(example[shown.now.at.indexOf(i)]!, i)) }] : []] : [],
    tip: (k: number) => { const n = shown?.now.at.indexOf(at[k]!) ?? -1; return shown && n >= 0 && <>10 sonuçtan 9’u {money(shown.now.p5[n]!, at[k])} ile {money(shown.now.p95[n]!, at[k])} arası<br />{example && <>Örnek yol {money(example[n]!, at[k])}<br /></>}</> },
  })
  return <>
    {header}
    <LifePlan life={life} sim={sim} page="simulasyon" onEdit={() => setEditing(true)} extra={lines} note={active ? 'Denediğin sayılarla. ' : ''} />
    <div className="controls"><button className="btn btn-sm btn-secondary" onClick={() => setSample(s => (s ?? -1) + 1)}>{example ? 'Başka bir örnek yol' : 'Örnek bir yol göster'}</button>{example && <button className="btn btn-sm btn-ghost" onClick={() => setSample(null)}>Örneği kaldır</button>}</div>
    {sim ? <Details life={sim.life} sim={sim} volatility={volatility} paths={own.paths} /> : <Card><p className="muted">Olası yollar deneniyor…</p></Card>}
    <FoldCard title="Başka sayılarla dene" hint={active ? 'Şu an denediğin sayılar geçerli' : 'Getiriyi, oynaklığı ve katkıyı planını bozmadan değiştir'}><TrialForm key={unit} base={{ pace: life.pace, volatility: usual, contribution: life.base.r.contribution }} risk={expected === null ? null : (1 + expected) / (1 + life.inflation) - 1} onApply={setTrial} active={active} /></FoldCard>
    <PhasesCard />
    <FoldCard title="Nasıl hesaplanıyor?" hint={`${plain(own.paths)} olası gelecek, yıllık oynaklık ${inText(volatility)}`}><div className="table-wrap"><table className="table"><tbody>{METHOD.map(([name, text]) => <tr key={name}><td><strong>{name}</strong><small>{text}</small></td></tr>)}</tbody></table></div></FoldCard>
    {editing && <PlanDialog title="Simülasyon varsayımları" specs={SPECS} initial={own} onClose={() => setEditing(false)} note={own.volatility === null ? `Şu an kullanılan oynaklık ${inText(usual)}. Getiriler emeklilik planından gelir.` : 'Getiriler emeklilik planından gelir.'}
      onSave={v => savePlan({ ...own, ...v as Pick<typeof own, 'volatility' | 'inflation' | 'paths' | 'seed'>, updatedAt: Date.now() })} />}
  </>
}

function Details({ life, sim: { now: sim, without }, volatility, paths }: { life: Life; sim: LifeSimulation; volatility: number; paths: number }) {
  const { money, number } = useLifeMoney(life), { now: { plan, r }, which, side } = life, end = sim.at.at(-1)!, after = r.months < end, retiredIndex = sim.at.indexOf(r.months)
  const age = (m: number) => Math.floor(r.age + m / 12 + 1e-9), bars = histogram(sim.retired), required = r.cases[which]!.required, reach = shareAtLeast(sim.retired, required)
  const levels = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5].map(k => plan.monthlySpend * k)
  const checks = [0, 36, 72, 108, r.months, end].filter((v, i, l) => v <= end && l.indexOf(v) === i).sort((a, b) => a - b).flatMap(m => { const i = sim.at.findIndex(x => x >= m); return i < 0 ? [] : [{ m: sim.at[i]!, i }] })
  return <>
    {r.months > 0 && <Card title={`Emekliliğe kaçla girersin? ${monthName(plan.retireAt)}`}><div className="grid grid-3">
      <Stat label="Kötü %5" hint="Yirmi yolun biri bunun altında kalır">{money(sim.p5[retiredIndex]!, r.months)}</Stat>
      <Stat label="Orta sonuç" hint="Yarısı altında, yarısı üstünde">{money(sim.p50[retiredIndex]!, r.months)}</Stat>
      <Stat label="İyi %5" hint="Yirmi yolun biri bunu aşar">{money(sim.p95[retiredIndex]!, r.months)}</Stat></div>
      <TimeChart kind="bars" neutral label="Emeklilik ayındaki portföyün dağılımı" format={v => '%' + plain(v, 0)} height={200}
        points={bars.map((b, i) => ({ label: compact(number(b.from, r.months)) + (i === bars.length - 1 ? '+' : ''), value: b.share * 100, tip: <><strong>{inText(b.share)}</strong>{money(b.from, r.months)}{b.to === Infinity ? ' ve üstü' : ` ile ${money(b.to, r.months)} arası`}</> }))} />
      <p className="field-hint">Dikeyde o aralığa düşen yolların payı. Gereken {money(required, r.months)}: yolların {pct(reach)} kadarı buna ulaşıyor. Orta sonuç, yukarıdaki düz çizgiden düşüktür; dalgalanma uzun vadede büyümeyi yavaşlatır.</p></Card>}
    {after && <div className="grid grid-wide">
      <Card title="Hangi yaşa kadar yeter?"><TimeChart kind="line" label="Yaşa göre paranın yetme olasılığı" name={side ? 'Ev alırsan' : undefined} format={v => '%' + plain(v, 0)} range={[0, 100]} height={200}
        points={sim.at.slice(retiredIndex).map((m, i) => { const alive = sim.alive[retiredIndex + i]!; return { label: String(age(m)), value: alive * 100, tip: <><strong>{pct(alive)}</strong>{age(m)} yaşında para bitmemiş{side && <><br />Ev almazsan {pct(without.alive[retiredIndex + i]!)}</>}</> } })}
        others={side ? [{ name: 'Ev almazsan', values: without.alive.slice(retiredIndex).map(v => v * 100) }] : []} />
        <p className="field-hint">Yatayda yaş, dikeyde parası bitmemiş yolların payı.</p></Card>
      <Card title="Ayda ne kadar harcanabilir?"><div className="table-wrap"><table className="table">
        <thead><tr><th>Aylık harcama</th><th className="n">{plan.endAge} yaşına yetme olasılığı</th></tr></thead>
        <tbody>{levels.map(v => <tr key={v}><td><span className="amount">{money(v)}</span>{v === plan.monthlySpend && <small>Planın</small>}</td><td className="n">{pct(shareAtLeast(sim.spendable, v))}</td></tr>)}</tbody>
      </table></div><p className="field-hint">Bugünkü parayla. %90 olasılıkla yetsin istersen ayda en çok {money(quantile(sim.spendable, 0.1))}, %75 için {money(quantile(sim.spendable, 0.25))} harcayabilirsin.</p></Card>
    </div>}
    <FoldCard title="Kontrol noktaları" hint="Yolda planın gerisinde kalıp kalmadığını buradan ölç"><div className="table-wrap"><table className="table"><thead><tr><th>Ne zaman</th><th className="n">Kötü %5</th><th className="n">Orta</th><th className="n">İyi %5</th></tr></thead>
      <tbody>{checks.map(({ m, i }) => <tr key={m}><td><strong>{m === 0 ? 'Bugün' : m === r.months ? 'Emeklilik' : m === end ? 'Planın sonu' : `${plain(m / 12, 1)} yıl sonra`}</strong><small>{monthName(lifeMonth(life, m))}, {age(m)} yaş</small></td><td className="n">{money(sim.p5[i]!, m)}</td><td className="n">{money(sim.p50[i]!, m)}</td><td className="n">{money(sim.p95[i]!, m)}</td></tr>)}</tbody></table></div>
      <p className="field-hint">Ay sonundaki portföy gerçekten kötü çizginin altına düşerse planı gözden geçirme zamanıdır.</p></FoldCard>
    {r.months >= 12 && <FoldCard title="Yolda neler yaşanabilir?" hint={`Emekliliğe kadar en derin düşüş ortalama ${pct(sim.drawdown.average)}`}><div className="table-wrap"><table className="table"><tbody>{([
      ['Yatırdığından azla emekli olmak', `Yatırdığın toplam ${money(sim.principal[retiredIndex]!, r.months)}${side ? ', evden çıkan düşülmüş' : ''}`, pct(sim.belowPrincipal)],
      ['En derin düşüş, ortalama', 'Emekliliğe kadar, katkılar sayılmadan', pct(sim.drawdown.average)],
      ['En derin düşüş, orta sonuç', 'Yolların yarısında daha az', pct(sim.drawdown.median)],
      ['En derin düşüş, en kötü yol', `${plain(paths)} yolun en kötüsü; daha kötüsü de olabilir. Oynaklık ${inText(volatility)}`, pct(sim.drawdown.worst)],
      ['Kayıpla kapanan yıl sayısı', `${plain(Math.floor(r.months / 12))} yılda, ortalama; enflasyon düşülünce eksi kalan yıllar`, plain(sim.badYears.average, 1)],
      ['En az bir kayıp yılı', 'Olasılık', pct(sim.badYears.any)], ['Beş ya da daha çok kayıp yılı', 'Olasılık', pct(sim.badYears.five)],
    ]).map(([label, hint, value]) => <tr key={label}><td><strong>{label}</strong><small>{hint}</small></td><td className="n">{value}</td></tr>)}</tbody></table></div></FoldCard>}
  </>
}

/** Planı değiştirmeden simülasyonu başka sayılarla çalıştırır. */
function TrialForm({ base, risk, onApply, active }: { base: { pace: Pace; volatility: number; contribution: number }; /** Risk sayfasındaki dağılımın enflasyon düşülmüş getirisi. */ risk: number | null; onApply: (t: Trial) => void; active: boolean }) {
  const { unit, closeRate } = useData(), { show } = useShow(), [text, setText] = useState({ annual: '', volatility: '', contribution: '' })
  const read = (key: keyof typeof text, turn: (v: number) => number) => { if (!text[key].trim()) return null; const v = parseInput(text[key]); return v === null ? NaN : turn(v) }
  const next: Trial = { annual: read('annual', v => v / 100), volatility: read('volatility', v => v / 100), contribution: read('contribution', v => unit === 'TRY' ? v / (closeRate ?? NaN) : v) }
  const bad = Object.values(next).some(Number.isNaN) || next.annual !== null && Math.abs(next.annual) > 0.5 || next.volatility !== null && (next.volatility < 0 || next.volatility > 3) || next.contribution !== null && next.contribution < 0
  const field = (key: keyof typeof text, label: string, hint: string) => <Field label={label} hint={hint}>{id => <NumberInput id={id} signed={key === 'annual'} value={text[key]} onChange={v => setText(t => ({ ...t, [key]: v }))} />}</Field>
  return <>
    <div className="form-grid spaced wide">{field('annual', 'Yıllık getiri, enflasyon düşülmüş, %', active ? '' : `Boşsa önce ${inText(base.pace.work)}, emeklilikte ${inText(base.pace.rest)}`)}{field('volatility', 'Yıllık oynaklık denemesi, %', `Boşsa ${inText(base.volatility)}`)}{field('contribution', `Aylık katkı, ${unit === 'TRY' ? '₺' : '$'}`, `Boşsa ${show(base.contribution)}`)}</div>
    {bad && <Notice kind="error">Getiri −50 ile 50, oynaklık 0 ile 300 arasında olmalı; katkı eksi olamaz.</Notice>}
    <div className="controls"><button className="btn btn-sm btn-primary" disabled={bad} onClick={() => onApply(Object.values(next).every(v => v === null) ? NO_TRIAL : next)}>Yeniden hesapla</button>
      {risk !== null && <button className="btn btn-sm btn-ghost" onClick={() => setText(t => ({ ...t, annual: plain(Math.round(risk * 1000) / 10, 1) }))}>Risk planımın getirisi, {inText(risk)}</button>}
      {active && <button className="btn btn-sm btn-ghost" onClick={() => { setText({ annual: '', volatility: '', contribution: '' }); onApply(NO_TRIAL) }}>Plana dön</button>}</div>
    <p className="field-hint">{active ? 'Sayfadaki sonuçlar denediğin sayılarla. ' : ''}Planın değişmez, kayıtlarına dokunmaz.</p></>
}
