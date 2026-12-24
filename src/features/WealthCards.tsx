import { useState } from 'react'
import { monthName, useData, useShow } from '../app/data'
import { ShareBars, TimeChart } from '../components/charts'
import { Card, Field, Notice, NumberInput, Stat } from '../components/ui'
import { monthsBetween } from '../engine/finance'
import { shiftMonth } from '../engine/months'
import { compact, parseInput, plain } from '../engine/numbers'
import { startSimulationPlan } from '../engine/phases'
import type { RetirementPlan } from '../engine/plans'
import { growthTo, retirementCase, segments, wealthMonths, type Retirement } from '../engine/retirement'
import { longUsCpi } from '../engine/world'

const NAMES = ['Temkinli', 'Orta', 'İyimser']
/** Önce milyonlar; emekliliğe kadar ulaşılmıyorsa daha küçük eşikler. */
const LIMITS = [1_000_000, 2_000_000, 5_000_000, 10_000_000, 500_000, 250_000, 100_000]
const spanName = (months: number) => [months >= 12 && `${Math.floor(months / 12)} yıl`, months % 12 && `${months % 12} ay`].filter(Boolean).join(' ')

/** Portföyün yıl yıl ve ay ay yolu, bugünkü ya da o günün parasıyla. */
export function WealthCard({ plan, r }: { plan: RetirementPlan; r: Retirement }) {
  const { plans } = useData(), { show, convert } = useShow()
  const [nominal, setNominal] = useState(false), [which, setWhich] = useState(1), [picked, setPicked] = useState<string | null>(null)
  const inflation = plans.find(p => p.id === 'simulation')?.inflation ?? startSimulationPlan().inflation
  const all = plan.returns.map(annual => wealthMonths(r, plan, annual)), longest = all.toSorted((a, b) => b.length - a.length)[0]!
  if (!longest.length) return null
  const factor = (month: string) => nominal ? (1 + inflation) ** (monthsBetween(r.month, month) / 12) : 1
  const points = [{ month: r.month, at: -1 }, ...longest.map((m, i) => ({ month: m.month, at: i })).filter((_, i) => (i + 1) % 12 === 0 || i === longest.length - 1)]
  const value = (path: number, p: typeof points[number]) => (p.at < 0 ? r.portfolio : all[path]![p.at]?.value ?? 0) * factor(p.month)
  const age = (m: string) => Math.floor(monthsBetween(plan.birth, m) / 12)
  const line = (path: number) => points.map(p => p.at >= all[path]!.length ? null : convert(value(path, p)))
  const months = all[which]!, years = [...new Set(months.map(m => m.month.slice(0, 4)))], year = picked && years.includes(picked) ? picked : years[0]!
  return <>
    <Card title="Portföy yıllar içinde">
      <div className="controls spaced"><div className="segmented" role="group" aria-label="Paranın değeri"><button type="button" aria-pressed={!nominal} onClick={() => setNominal(false)}>Bugünkü para</button><button type="button" aria-pressed={nominal} onClick={() => setNominal(true)}>O günün parası</button></div></div>
      <TimeChart kind="line" label="Orta getiriyle yıl yıl portföy" name="Orta" format={compact} others={[{ name: 'Temkinli', values: line(0) }, { name: 'İyimser', values: line(2) }]}
        points={points.map(p => ({ label: p.month.slice(0, 4), value: convert(value(1, p)) ?? 0, tip: <><strong>{show(value(1, p))}</strong>Temkinli {show(value(0, p))}<br />İyimser {show(value(2, p))}<br />{age(p.month)} yaş, {monthName(p.month)}</> }))}
        marks={[{ index: points.findIndex(p => p.month >= plan.retireAt), label: 'Emeklilik' }].filter(m => m.index > 0)} />
      <p className="field-hint">{NAMES.map((n, i) => { const end = all[i]!.at(-1)!; return end.value <= 0 ? `${n}: para ${monthName(end.month)} biter.` : `${n}: ${plan.endAge} yaşında bugünkü parayla ${show(end.value)}, o günün parasıyla ${show(end.value * (1 + inflation) ** (monthsBetween(r.month, end.month) / 12))} kalır.` }).join(' ')} O günün parası yılda %{plain(inflation * 100, 1)} dolar enflasyonuyla; oranı Simülasyon sayfasından değiştirebilirsin.</p></Card>
    <Card title="Ay ay portföy">
      <div className="controls spaced"><div className="segmented" role="group" aria-label="Getiri varsayımı">{NAMES.map((n, i) => <button key={n} type="button" aria-pressed={which === i} onClick={() => setWhich(i)}>{n}</button>)}</div>
        <select className="select" style={{ width: 'auto' }} aria-label="Ay ay gösterilen yıl" value={year} onChange={e => setPicked(e.target.value)}>{years.map(y => <option key={y} value={y}>{y}, {age(y + '-12')} yaş</option>)}</select></div>
      <div className="table-wrap" tabIndex={0} role="group" aria-label="Seçilen yılın ayları"><table className="table"><thead><tr><th>Ay</th><th className="n">Ay başı</th><th className="n">Getiri</th><th className="n">Eklenen, çekilen</th><th className="n">Ay sonu</th></tr></thead>
        <tbody>{months.filter(m => m.month.startsWith(year)).map(m => { const f = factor(m.month); return <tr key={m.month}><td><strong>{monthName(m.month)}</strong>{m.retired && <small>Emekli</small>}</td><td className="n">{show(m.open * factor(shiftMonth(m.month, -1)))}</td><td className="n">{show((m.open + m.gain) * f - m.open * factor(shiftMonth(m.month, -1)))}</td><td className="n">{show(m.flow * f)}</td><td className="n"><strong>{show(m.value * f)}</strong></td></tr> })}</tbody></table></div>
      <p className="field-hint">{nominal ? 'O günün parasıyla; getiri enflasyonu da içerir.' : 'Bugünkü parayla; getiri enflasyon düşülmüş hâlidir.'} Yukarıdaki grafikten değiştirebilirsin.</p></Card>
  </>
}

/** Planın bölümleri ve sıradaki büyük eşiğe paranın nereden geleceği. */
export function SegmentsCard({ plan, r }: { plan: RetirementPlan; r: Retirement }) {
  const { plans } = useData(), { show } = useShow()
  const months = wealthMonths(r, plan, plan.returns[1]), list = segments(months, plan, plans.find(p => p.id === 'simulation')?.phases)
  const limit = LIMITS.find(l => growthTo(months, l)), way = limit ? growthTo(months, limit) : null
  return <>
    {list.length > 0 && <Card title="Evre evre plan"><div className="table-wrap" tabIndex={0} role="group" aria-label="Planın evreleri"><table className="table"><thead><tr><th>Evre</th><th className="n">Başında</th><th className="n">Ayda ortalama</th><th className="n">Getiriden</th><th className="n">Sonunda</th></tr></thead>
      <tbody>{list.map(s => <tr key={s.from}><td style={{ minWidth: 150 }}><strong>{s.name}</strong><small>{monthName(s.from)} ile {monthName(s.to)} arası, {spanName(s.months)}</small></td><td className="n">{show(s.open)}</td><td className="n">{show(s.flow / s.months)}<small>{s.flow < 0 ? 'çekilir' : 'eklenir'}</small></td><td className="n">{show(s.gain)}</td><td className="n"><strong>{s.close > 0 ? show(s.close) : 'Bitti'}</strong></td></tr>)}</tbody></table></div>
      <p className="field-hint">Orta getiriyle, bugünkü parayla. Katkının değişeceği dönemleri aşağıdaki Katkı evrelerinden eklersin.</p></Card>}
    {way && limit && <Card title={`${plain(limit)} dolara nasıl ulaşırsın?`}>
      <ShareBars full={1} items={([['Bugünkü portföy', way.start], ['Ekleyeceğin', way.added], ['Getiri', way.gained]] as const).map(([label, v]) => { const total = way.start + way.added + way.gained; return { label, share: Math.max(0, v / total), text: `${plain(v / total * 100, 0)}% · ${show(v)}` } })} />
      <p className="field-hint">Orta getiriyle {monthName(way.month)} ayında, bugünkü doların değeriyle.</p></Card>}
  </>
}

/** Planı değiştirmeden başka sayılarla dener; boş alan plandaki değeri kullanır. */
export function OwnScenarioCard({ plan, r }: { plan: RetirementPlan; r: Retirement }) {
  const { unit, closeRate } = useData(), { show } = useShow()
  const [text, setText] = useState({ saving: '', spend: '', rate: '', age: '' })
  const sign = unit === 'TRY' ? '₺' : '$', usd = (v: number) => unit === 'TRY' ? v / (closeRate ?? NaN) : v
  const read = (key: keyof typeof text, base: number, turn = (v: number) => v) => text[key].trim() ? turn(parseInput(text[key]) ?? NaN) : base
  const saving = read('saving', r.contribution, usd), spend = read('spend', plan.monthlySpend, usd), annual = read('rate', plan.returns[1], v => v / 100), age = read('age', r.retireAge)
  const own = text.saving.trim() !== '', months = Math.max(0, Math.round(age * 12 - r.age * 12)), retireAt = shiftMonth(r.month, months)
  const ok = [saving, spend, annual, age].every(Number.isFinite) && saving >= 0 && spend >= 0 && annual > -0.5 && annual < 0.5 && age >= r.age && age < plan.endAge
  const trial: RetirementPlan = { ...plan, monthlySpend: spend, retireAt }, path: Retirement = { ...r, months, retireAge: age, contributionAt: own ? () => saving : r.contributionAt }
  const c = ok ? retirementCase(trial, path, annual) : null, end = ok ? wealthMonths(path, trial, annual).at(-1) : undefined
  const field = (key: keyof typeof text, label: string, hint: string) => <Field label={label} hint={hint}>{id => <NumberInput id={id} signed={key === 'rate'} value={text[key]} onChange={v => setText(t => ({ ...t, [key]: v }))} />}</Field>
  return <Card title="Kendi senaryon" action={Object.values(text).some(Boolean) && <button className="btn btn-sm btn-ghost" onClick={() => setText({ saving: '', spend: '', rate: '', age: '' })}>Plana dön</button>}>
    <div className="form-grid spaced wide">{field('saving', `Aylık katkı denemesi, ${sign}`, `Boşsa ${show(r.contribution)}`)}{field('spend', `Aylık harcama denemesi, ${sign}`, `Boşsa ${show(plan.monthlySpend)}`)}
      {field('rate', 'Yıllık getiri denemesi, %', `Boşsa %${plain(plan.returns[1] * 100, 1)}`)}{field('age', 'Emeklilik yaşı denemesi', `Boşsa ${plain(r.retireAge, 1)}`)}</div>
    {!c ? <Notice kind="error">Sayılardan biri okunamadı ya da sınırın dışında. Emeklilik yaşı bugünkü yaşınla {plan.endAge} arasında olmalı.</Notice> : <div className="grid grid-3">
      <Stat label="Karşılama" hint={c.ratio !== null && c.ratio >= 1 ? 'Para yetiyor' : 'Birikecek ÷ gereken'}>{c.ratio === null ? '–' : `%${plain(Math.floor(c.ratio * 100), 0)}`}</Stat>
      <Stat label="Birikecek" hint={`${monthName(retireAt)}; gereken ${show(c.required)}`}>{show(c.projected)}</Stat>
      <Stat label="Sonunda" hint={end && end.value <= 0 ? 'Para bu ay biter' : `${plan.endAge} yaşında kalan`}>{!end ? '–' : end.value <= 0 ? monthName(end.month) : show(end.value)}</Stat></div>}
    <p className="field-hint">Planın değişmez; yalnız burada denenir. Bugünkü parayla.</p></Card>
}

/** ABD fiyat artışının uzun ortalamaları: plandaki enflasyon varsayımını tartmak için. */
export function InflationAveragesCard({ from }: { from: string }) {
  let last = from
  for (let i = 0; i < 6 && !longUsCpi(last); i++) last = shiftMonth(last, -1)
  const end = longUsCpi(last), rows = [5, 10, 20, 30, 50, 100].flatMap(years => { const start = longUsCpi(shiftMonth(last, -12 * years)); return start && end ? [{ years, rate: (end / start) ** (1 / years) - 1 }] : [] })
  if (!rows.length) return null
  return <Card title="Dolar enflasyonu uzun vadede"><div className="table-wrap"><table className="table"><tbody>{rows.map(r => <tr key={r.years}><td><strong>Son {r.years} yıl</strong><small>Bugünkü 100 doların {r.years} yıl önceki karşılığı {plain(100 / (1 + r.rate) ** r.years, 0)} dolar</small></td><td className="n">Yılda %{plain(r.rate * 100, 1)}</td></tr>)}</tbody></table></div>
    <p className="field-hint">ABD tüketici fiyatları, {monthName(last)} sonuna kadar.</p></Card>
}
