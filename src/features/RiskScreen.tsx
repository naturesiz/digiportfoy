import { useState } from 'react'
import { monthName, useData, useShow } from '../app/data'
import { toast } from '../app/toast'
import { TimeChart } from '../components/charts'
import { AnalysisHeader } from '../components/PlanForm'
import { Card, Dialog, Empty, Field, Money, Notice, NumberInput, Rate, Stat } from '../components/ui'
import { useAction } from '../components/useAction'
import { savePlan } from '../db/repo'
import { nasdaqChange, usdTryVolatility } from '../engine/market'
import { cashMonths } from '../engine/cashflow'
import { openings, warnings } from '../engine/history'
import { parseInput, percent, plain } from '../engine/numbers'
import { v6Scores } from '../engine/scoreV6'
import type { RiskPlan } from '../engine/plans'
import { classWeights, liraWeights, measuredRisk, monthlyTail, riskAtCorrelation, riskModel, riskMultiple, startRiskPlan, tryWeights, validCorrelation, withProperty, type CurrencyRisk, type RiskModel } from '../engine/risk'
import { CurrencyDaysCard, GaugesCard } from './RiskCards'
import { CorrelationCard, FormulasCard, ForwardCard, OpeningsCard, RiskReturnCard, SharesCard, ShockCard } from './RiskCharts'
import { PROPERTY } from '../engine/types'
import { TargetCard } from './TargetCard'
import { stressTests } from '../engine/stress'

const ORDER = { warn: 0, ok: 1, unknown: 2 }, BADGE = { warn: ['badge-warning', 'Var'], ok: ['badge-success', 'Yok'], unknown: ['', 'Veri az'] } as const
const LEVELS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]
const share = (v: number) => plain(v * 100, 1) + '%'
/** Cümle içinde: %10,8. */
const inText = (v: number) => '%' + plain(v * 100, 1)

export default function RiskScreen() {
  const { results, view, accounts, plans, unit, lira } = useData()
  const { show, convert } = useShow()
  const [editing, setEditing] = useState(false), [property, setProperty] = useState(false)
  const last = results.at(-1), saved = plans.find(p => p.id === 'risk')
  const header = <AnalysisHeader title="Risk" subtitle={last && `${monthName(last.month)} kapanışındaki dağılıma göre${unit === 'TRY' ? '; oranlar dolar bazında' : ''}`}>{last && <button className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>Varsayımlar</button>}</AnalysisHeader>
  if (!last || last.close <= 0) return <>{header}<Card><Empty title="Risk için bir ay kapanışı gerekiyor">Ayı kapatınca portföyünün riski burada çıkar.</Empty></Card></>
  const plan = saved ?? startRiskPlan(), weights = classWeights(last, accounts), all = property && last.property > 0
  const unknown = accounts.filter(a => a.tlShare === null && last.rows.some(r => r.accountId === a.id && r.close > 0))
  const currency: CurrencyRisk = { risk: usdTryVolatility, share: liraWeights(last, accounts, weights) }
  const used = all ? withProperty(plan) : plan, spread = all ? new Map([...weights, [PROPERTY, last.property]]) : weights
  const model = riskModel(used, spread, currency), worth = all ? last.close + last.property : last.close
  const measured = measuredRisk(results, plan.riskFree, nasdaqChange), shocks = stressTests(view.at(-1)!, accounts, unit)
  const score = v6Scores(results).map(s => s.score), tail = monthlyTail(results), year = results.slice(-12), house = plans.find(p => p.id === 'house')
  const liquid = (weights.get('Para piyasası') ?? 0) + (weights.get('Nakit') ?? 0), good = openings({ results, score, liquid, loanRate: house?.loanRate ?? null, money: show, percent })
  const signs = warnings({ results, cash: cashMonths(results), score, rate: m => lira?.end(m) ?? null, percent, name: monthName }).toSorted((a, b) => ORDER[a.state] - ORDER[b.state])
  const missing = model && 'missing' in model ? model.missing : []
  return <>
    {header}
    {!saved && <Notice kind="info">Genel başlangıç varsayımları kullanılıyor. “Varsayımlar”dan kendi beklentini yazabilirsin.</Notice>}
    {missing.length > 0 && <Notice>{missing.join(', ')} için varsayım yok; toplam risk hesaplanamıyor. <button className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>Varsayım yaz</button></Notice>}
    <ForwardCard liquid={liquid} />
    <Card title="Erken uyarı"><div className="table-wrap"><table className="table"><tbody>{signs.map(s => <tr key={s.label}><td><strong>{s.label}</strong><small>{s.text}</small></td>
      <td className="n"><span className={'badge ' + BADGE[s.state][0]}>{BADGE[s.state][1]}</span></td></tr>)}</tbody></table></div>
      <p className="field-hint">Üstteki işaretlerden biri varsa bakmaya değer; hiçbiri tek başına karar değildir. Oranlar dolar bazında.</p></Card>
    <OpeningsCard list={good} />
    {model && 'risk' in model && <>
      {last.property > 0 && <div className="controls"><div className="segmented" role="group" aria-label="Risk hesabına giren"><button type="button" aria-pressed={!property} onClick={() => setProperty(false)}>Yalnız portföy</button><button type="button" aria-pressed={property} onClick={() => setProperty(true)}>Mülk dahil</button></div></div>}
      {all && <p className="field-hint">Mülk, yıllık %3 getiri ve %8 riskle, borsalardan bağımsız sayılır. Hedef ve uyarı kartlarına girmez.</p>}
      <div className="grid grid-2">
        <Stat label="Yıllık risk" hint={`Üç yılın ikisinde sonuç, beklentinin en çok ${inText(model.risk)} altında ya da üstünde kalır. Aylık ${inText(model.monthlyRisk)}.`}>{share(model.risk)}</Stat>
        <Stat label="Beklenen yıllık getiri" hint="Sınıf beklentilerinin ağırlıklı ortalaması"><Rate value={model.expected} /></Stat>
        <Stat label="Kötü bir yılda" hint={`Yirmi yılda bir bundan da kötüsü olur; o zaman ortalama kayıp ${show(model.cvar95 * worth)}.`}>{model.var95 > 0 ? <Money value={convert(-model.var95 * worth)} signed /> : 'Kayıp beklenmiyor'}</Stat>
        <Stat label="Riskin karşılığı (Sharpe)" hint={`0,5 orta, 1 ve üstü iyi. Risksiz oran ${inText(plan.riskFree)}. Aylık karşılığı ${model.monthlySharpe === null ? '–' : plain(model.monthlySharpe, 2)}.`}>{model.sharpe === null ? '–' : plain(model.sharpe, 2)}</Stat>
      </div>
      <SharesCard model={model} total={worth} />
      <TargetCard plan={plan} weights={weights} />
      <Card title="Risk nereden geliyor?"><div className="table-wrap"><table className="table">
        <thead><tr><th>Sınıf</th><th className="n">Portföydeki pay</th><th className="n">Riskteki pay</th><th className="n">Payına göre</th><th className="n">Verim</th></tr></thead>
        <tbody>{model.parts.map(p => <tr key={p.name}><td><strong>{p.name}</strong></td><td className="n">{share(p.weight)}</td><td className="n">{share(p.contribution)}</td><Tint value={riskMultiple(p)} /><td className="n">{p.efficiency === null ? '–' : plain(p.efficiency, 2)}</td></tr>)}</tbody>
      </table></div>
        <p className="field-hint">Payına göre: riskteki pay ÷ portföydeki pay. 1’in üstündeki sınıf yer kapladığından çok risk taşır (kırmızı), altındaki riski azaltır (yeşil). Verim: risksiz oranın üstündeki beklenen getiri ÷ risk. {model.currencyShare < 0 ? `Dolar kuru bu dağılımda toplam riski ${inText(-model.currencyShare)} azaltıyor` : `Toplam riskin ${inText(model.currencyShare)} kadarı dolar kurundan geliyor`}; kurun 2020’den beri ölçülen yıllık oynaklığı {inText(usdTryVolatility)}.
          {unknown.length > 0 && ` TL payı yazılmamış hesaplar dolar sayıldı: ${unknown.map(a => a.name).join(', ')}.`}</p></Card>
      <RiskReturnCard plan={used} model={model} />
      <CorrelationCard plan={used} model={model} />
      <GaugesCard model={model} measured={measured} />
      <WeightCard key={last.month + plan.updatedAt + property} plan={used} now={model} currency={currency} />
      {model.correlation !== null && <Card title="Hepsi birlikte hareket ederse risk ne olur?">
        <TimeChart kind="line" label="Korelasyona göre yıllık risk" format={v => plain(v, 1)} height={200}
          points={LEVELS.map(level => { const risk = riskAtCorrelation(used, spread, level, currency)!; return { label: plain(level, 1), value: risk * 100, tip: <><strong>{share(risk)}</strong>Korelasyon {plain(level, 1)}</> } })} />
        <p className="field-hint">Yatayda sınıfların birlikte hareket etme derecesi, dikeyde yıllık risk (%). Bugünkü dağılımın ortalaması {plain(model.correlation, 2)}. 0,3’ün altı iyi dağılmış, 0,7’nin üstü neredeyse tek yatırım gibi davranır.
          {model.diversification !== null && ` Dağıtmanın katkısı ${plain(model.diversification, 2)}: 1 hiç yok, 1,3 ve üstü iyi.`}</p></Card>}
    </>}
    <CurrencyDaysCard volatility={usdTryVolatility} liraUsd={[...weights].reduce((s, [name, v]) => s + v * (currency.share.get(name) ?? 0), 0)} />
    {!model && <Notice kind="error">Korelasyon tablosu kendi içinde tutarsız. “Varsayımlar”dan düzelt.</Notice>}
    {shocks.length > 0 && <Card title="Şunlar olursa bugün ne kaybedersin?"><div className="table-wrap"><table className="table"><tbody>{shocks.map(s => <tr key={s.label}><td><strong>{s.label}</strong><small>{s.hint}</small></td>
      <td className="n"><Money value={s.loss} signed /></td><td className="n"><Rate value={s.loss / view.at(-1)!.close} /></td></tr>)}</tbody></table></div></Card>}
    {model && 'risk' in model && <ShockCard expected={model.expected} contribution={year.reduce((s, r) => s + r.contribution - r.withdrawal, 0) / year.length} />}
    {measured && <Card title={`Gerçekleşen, ${measured.months} ay`}><div className="table-wrap"><table className="table"><tbody>
      {[
        ['Yıllık oynaklık', 'Aylık getirilerin dalgalanması', measured.volatility === null ? '–' : share(measured.volatility)],
        ['En derin düşüş', 'Zirveden, ay kapanışlarına göre', percent(Math.min(...results.map(r => r.drawdown)))],
        ...tail ? [['Kötü bir ay', `Yirmi ayda bir bundan kötüsü oldu; o ayların ortalaması ${percent(tail.average)}, en kötüsü ${percent(tail.worst)}`, percent(tail.limit)]] : [],
        ['Sortino', 'Son 12 ay; yalnız kötü ayları risk sayar', measured.sortino === null ? '–' : plain(measured.sortino, 2)],
        ['Calmar', 'Yıllık getiri ÷ en derin düşüş', measured.calmar === null ? '–' : plain(measured.calmar, 2)],
        ['Nasdaq’a duyarlılık (beta)', 'Nasdaq %1 oynayınca portföyün ortalama kaç % oynadığı', measured.beta === null ? '–' : plain(measured.beta.value, 2)],
        ['Nasdaq’a göre aylık fark', 'Portföyün aylık getirisi − Nasdaq', measured.versus === null ? '–' : percent(measured.versus.monthly, 2)],
        ['Bilgi oranı', 'Farkın istikrarı; 0’ın üstü Nasdaq’tan iyi, altı kötü', measured.versus?.ratio == null ? '–' : plain(measured.versus.ratio, 2)],
      ].map(([label, hint, value]) => <tr key={label}><td><strong>{label}</strong><small>{hint}</small></td><td className="n">{value}</td></tr>)}
    </tbody></table></div></Card>}
    <FormulasCard />
    {editing && <RiskDialog plan={plan} missing={missing} onClose={() => setEditing(false)} />}
  </>
}

/** Kat sayısı, rengiyle birlikte: 1 ortada, 0 yeşil, 2 ve üstü kırmızı. */
function Tint({ value }: { value: number | null }) {
  if (value === null) return <td className="n">–</td>
  const t = Math.max(-1, Math.min(1, value - 1))
  return <td className="n" style={{ background: `color-mix(in srgb, var(--c-${t > 0 ? 'danger' : 'success'}) ${Math.round(4 + Math.abs(t) * 30)}%, var(--c-surface))` }}>{plain(value, 1)} kat</td>
}

/** Dağılımı değiştirmeyi dener; hiçbir kayda dokunmaz. */
function WeightCard({ plan, now, currency }: { plan: RiskPlan; now: RiskModel; currency: CurrencyRisk }) {
  const start = () => Object.fromEntries(plan.classes.map(c => { const w = now.parts.find(p => p.name === c.name)?.weight ?? 0; return [c.name, w ? plain(w * 100, 1) : ''] }))
  const [text, setText] = useState<Record<string, string>>(start)
  const values = plan.classes.map(c => [c.name, text[c.name]?.trim() ? parseInput(text[c.name]!) : 0] as const), bad = values.some(([, v]) => v === null || v < 0)
  const total = values.reduce((s, [, v]) => s + (v ?? 0), 0), next = bad || total <= 0 ? null : tryWeights(plan, new Map(values.map(([n, v]) => [n, v!])), currency)
  const rows: Array<[string, string, string]> = next ? [
    ['Yıllık risk', share(now.risk), share(next.risk)], ['Beklenen yıllık getiri', share(now.expected), share(next.expected)],
    ['Kötü bir yılda kayıp', share(now.var95), share(next.var95)], ['Riskin karşılığı (Sharpe)', now.sharpe === null ? '–' : plain(now.sharpe, 2), next.sharpe === null ? '–' : plain(next.sharpe, 2)],
  ] : []
  return <Card title="Dağılımı değiştirsem ne olur?" action={<button className="btn btn-ghost btn-sm" onClick={() => setText(start())}>Bugünküne dön</button>}>
    <div className="form-grid spaced">{plan.classes.map(c => <Field key={c.name} label={`${c.name}, %`}>{id => <NumberInput id={id} value={text[c.name] ?? ''} onChange={v => setText(t => ({ ...t, [c.name]: v }))} />}</Field>)}</div>
    {next ? <div className="table-wrap"><table className="table"><thead><tr><th /><th className="n">Bugün</th><th className="n">Deneme</th></tr></thead>
      <tbody>{rows.map(([label, a, b]) => <tr key={label}><td><strong>{label}</strong></td><td className="n">{a}</td><td className="n"><strong>{b}</strong></td></tr>)}</tbody></table></div> : <Notice kind="error">Yüzdeleri sıfır ya da üstü sayılarla yaz.</Notice>}
    <p className="field-hint">{next && Math.abs(total - 100) > 0.5 ? `Yazdıklarının toplamı %${plain(total, 1)}; hesapta 100’e oranlanır. ` : ''}Yalnız denemedir, kayıtlarına dokunmaz.</p>
  </Card>
}

function RiskDialog({ plan, missing, onClose }: { plan: RiskPlan; missing: string[]; onClose: () => void }) {
  const names = [...plan.classes.map(c => c.name), ...missing]
  const text = (v: number) => plain(v * 100)
  const [free, setFree] = useState(text(plan.riskFree))
  const [rows, setRows] = useState(() => names.map((_, i) => { const c = plan.classes[i]; return { expected: c ? text(c.expected) : '', risk: c ? text(c.risk) : '' } }))
  const [cor, setCor] = useState(() => names.map((_, i) => names.map((_, j) => i === j ? '1' : plain(plan.correlation[i]?.[j] ?? 0.3))))
  const { error, busy, run } = useAction()
  const number = (raw: string, label: string) => { const n = parseInput(raw); if (n === null) throw new Error(`${label} okunamadı.`); return n }
  return <Dialog title="Risk varsayımları" wide onClose={onClose}>
    <p className="muted">Getiri ve riskler yıllık yüzdedir. TL varlıklarda riski TL cinsinden yaz; kur riski ayrıca eklenir.</p>
    <Field label="Risksiz yıllık getiri, %">{id => <NumberInput id={id} value={free} onChange={setFree} />}</Field>
    <div className="table-wrap"><table className="table"><thead><tr><th>Sınıf</th><th className="n">Beklenen getiri, %</th><th className="n">Risk, %</th></tr></thead>
      <tbody>{names.map((name, i) => <tr key={name}><td><strong>{name}</strong></td>{(['expected', 'risk'] as const).map(k => <td key={k} className="n"><NumberInput aria-label={`${name} ${k === 'risk' ? 'risk' : 'beklenen getiri'}`} signed={k === 'expected'} value={rows[i]![k]}
        onChange={v => setRows(l => l.map((r, n) => n === i ? { ...r, [k]: v } : r))} /></td>)}</tr>)}</tbody></table></div>
    <h3 className="section-title">Korelasyonlar</h3>
    <p className="muted">1 birlikte hareket eder, 0 ilgisiz, −1 tersine hareket eder.</p>
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Korelasyon tablosu"><table className="table"><thead><tr><th />{names.slice(0, -1).map(n => <th key={n} className="n">{n}</th>)}</tr></thead>
      <tbody>{names.slice(1).map((name, k) => { const i = k + 1; return <tr key={name}><td><strong>{name}</strong></td>{names.slice(0, -1).map((other, j) => <td key={other} className="n">{j < i && <NumberInput aria-label={`${name} ile ${other}`} signed value={cor[i]![j]!}
        onChange={v => setCor(c => c.map((r, a) => r.map((x, b) => a === i && b === j || a === j && b === i ? v : x)))} />}</td>)}</tr> })}</tbody></table></div>
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
      <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => {
        const correlation = cor.map((r, i) => r.map((v, j) => i === j ? 1 : number(v, `${names[i]} ile ${names[j]} korelasyonu`)))
        if (!validCorrelation(correlation)) throw new Error('Korelasyonlar birbirini tutmuyor. Aynı şeyle birlikte hareket eden iki sınıf birbiriyle ters hareket edemez.')
        await savePlan({
          id: 'risk', riskFree: number(free, 'Risksiz getiri') / 100, correlation, updatedAt: Date.now(),
          classes: names.map((name, i) => ({ name, expected: number(rows[i]!.expected, `${name} beklenen getirisi`) / 100, risk: number(rows[i]!.risk, `${name} riski`) / 100, ...plan.classes[i]?.target === undefined ? {} : { target: plan.classes[i].target } })),
        })
        toast('Kaydedildi'); onClose()
      })}>Kaydet</button></div>
  </Dialog>
}
