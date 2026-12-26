import { useState } from 'react'
import { monthName, useData, useShow } from '../app/data'
import { ShareBars } from '../components/charts'
import { Field, Notice, NumberInput, Stat } from '../components/ui'
import { monthsBetween } from '../engine/finance'
import { shiftMonth } from '../engine/months'
import { parseInput, plain, share } from '../engine/numbers'
import type { Pace } from '../engine/phases'
import type { RetirementPlan } from '../engine/plans'
import { growthTo, retirementCase, segments, wealthMonths, type Retirement, type WealthMonth } from '../engine/retirement'
import { longUsCpi } from '../engine/world'
import { useLifeMoney, type Life } from './useLife'

/** Önce milyonlar; emekliliğe kadar ulaşılmıyorsa daha küçük eşikler. */
const LIMITS = [1_000_000, 2_000_000, 5_000_000, 10_000_000, 500_000, 250_000, 100_000]
const spanName = (months: number) => [months >= 12 && `${Math.floor(months / 12)} yıl`, months % 12 && `${months % 12} ay`].filter(Boolean).join(' ')

interface Shown { plan: RetirementPlan; life: Life; months: WealthMonth[] }
/** Seçilen yılın ayları: ay başı, getiri, eklenen ya da çekilen, ay sonu. */
export function MonthsTable({ plan, life, months }: Shown) {
  const { show } = useShow(), { factor } = useLifeMoney(life), [picked, setPicked] = useState<string | null>(null)
  const years = [...new Set(months.map(m => m.month.slice(0, 4)))], year = picked && years.includes(picked) ? picked : years[0], start = life.base.r.month
  const age = (m: string) => Math.floor(monthsBetween(plan.birth, m) / 12), at = (m: string) => factor(monthsBetween(start, m))
  if (!year) return <p className="muted">Gösterilecek ay yok.</p>
  return <><div className="controls spaced"><select className="select" style={{ width: 'auto' }} aria-label="Ay ay gösterilen yıl" value={year} onChange={e => setPicked(e.target.value)}>{years.map(y => <option key={y} value={y}>{y}, {age(y + '-12')} yaş</option>)}</select></div>
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Seçilen yılın ayları"><table className="table"><thead><tr><th>Ay</th><th className="n">Ay başı</th><th className="n">Getiri</th><th className="n">Eklenen, çekilen</th><th className="n">Ay sonu</th></tr></thead>
      <tbody>{months.filter(m => m.month.startsWith(year)).map(m => { const f = at(m.month), open = m.open * at(shiftMonth(m.month, -1)); return <tr key={m.month}><td><strong>{monthName(m.month)}</strong>{m.retired && <small>Emekli</small>}</td><td className="n">{show(open)}</td><td className="n">{show((m.open + m.gain) * f - open)}</td><td className="n">{show(m.flow * f)}</td><td className="n"><strong>{show(m.value * f)}</strong></td></tr> })}</tbody></table></div>
    <p className="field-hint">{life.nominal ? 'O günün parasıyla; getiri enflasyonu da içerir.' : 'Bugünkü parayla; getiri enflasyon düşülmüş hâlidir.'}{life.side && ' Evin peşinatı, taksiti ve ödenmeyen kira “Eklenen, çekilen” içindedir.'}</p></>
}

/** Planın bölümleri ve sıradaki büyük eşiğe paranın nereden geleceği; bugünkü parayla. */
export function SegmentsTable({ plan, months }: Omit<Shown, 'life'>) {
  const { plans } = useData(), { show } = useShow(), list = segments(months, plan, plans.find(p => p.id === 'simulation')?.phases)
  const limit = LIMITS.find(l => growthTo(months, l)), way = limit ? growthTo(months, limit) : null
  return <>
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Planın evreleri"><table className="table"><thead><tr><th>Evre</th><th className="n">Başında</th><th className="n">Ayda ortalama</th><th className="n">Getiriden</th><th className="n">Sonunda</th></tr></thead>
      <tbody>{list.map(s => <tr key={s.from}><td style={{ minWidth: 150 }}><strong>{s.name}</strong><small>{monthName(s.from)} ile {monthName(s.to)} arası, {spanName(s.months)}</small></td><td className="n">{show(s.open)}</td><td className="n">{show(s.flow / s.months)}<small>{s.flow < 0 ? 'çekilir' : 'eklenir'}</small></td><td className="n">{show(s.gain)}</td><td className="n"><strong>{s.close > 0 ? show(s.close) : 'Bitti'}</strong></td></tr>)}</tbody></table></div>
    {way && limit && <><h3 className="section-title section-gap">{plain(limit)} dolara nasıl ulaşırsın?</h3>
      <ShareBars full={1} items={([['Bugünkü portföy', way.start], ['Ekleyeceğin', way.added], ['Getiri', way.gained]] as const).map(([label, v]) => { const total = way.start + way.added + way.gained; return { label, share: Math.max(0, v / total), text: `${share(v / total, 0)} · ${show(v)}` } })} />
      <p className="field-hint">{monthName(way.month)} ayında.</p></>}
    <p className="field-hint">Bugünkü parayla.</p></>
}

/** Planı değiştirmeden başka sayılarla dener; boş alan plandaki değeri kullanır. */
export function OwnScenario({ plan, r, pace }: { plan: RetirementPlan; r: Retirement; pace: Pace }) {
  const { unit, closeRate } = useData(), { show } = useShow()
  const [text, setText] = useState({ saving: '', spend: '', rate: '', age: '' })
  const sign = unit === 'TRY' ? '₺' : '$', usd = (v: number) => unit === 'TRY' ? v / (closeRate ?? NaN) : v
  const read = (key: keyof typeof text, base: number, turn = (v: number) => v) => text[key].trim() ? turn(parseInput(text[key]) ?? NaN) : base
  const saving = read('saving', r.contribution, usd), spend = read('spend', plan.monthlySpend, usd), annual = read('rate', pace.rest, v => v / 100), age = read('age', r.retireAge)
  const own = text.saving.trim() !== '', months = Math.max(0, Math.round(age * 12 - r.age * 12)), retireAt = shiftMonth(r.month, months)
  const ok = [saving, spend, annual, age].every(Number.isFinite) && saving >= 0 && spend >= 0 && annual > -0.5 && annual < 0.5 && age >= r.age && age < plan.endAge
  const trial: RetirementPlan = { ...plan, monthlySpend: spend, retireAt }, path: Retirement = { ...r, months, retireAge: age, contributionAt: own ? () => saving : r.contributionAt }
  const tried = { ...pace, ...text.rate.trim() ? { work: annual, rest: annual } : {}, ...own ? { saving: 1 } : {} }, c = ok ? retirementCase(trial, path, tried) : null, end = ok ? wealthMonths(path, trial, tried).at(-1) : undefined
  const field = (key: keyof typeof text, label: string, hint: string) => <Field label={label} hint={hint}>{id => <NumberInput id={id} signed={key === 'rate'} value={text[key]} onChange={v => setText(t => ({ ...t, [key]: v }))} />}</Field>
  return <>
    <div className="form-grid spaced wide">{field('saving', `Aylık katkı denemesi, ${sign}`, `Boşsa ${show(r.contribution)}`)}{field('spend', `Aylık harcama denemesi, ${sign}`, `Boşsa ${show(plan.monthlySpend)}`)}
      {field('rate', 'Yıllık getiri denemesi, %', `Boşsa önce %${plain(pace.work * 100, 1)}, emeklilikte %${plain(pace.rest * 100, 1)}`)}{field('age', 'Emeklilik yaşı denemesi', `Boşsa ${plain(r.retireAge, 1)}`)}</div>
    {!c ? <Notice kind="error">Sayılardan biri okunamadı ya da sınırın dışında. Emeklilik yaşı bugünkü yaşınla {plan.endAge} arasında olmalı.</Notice> : <div className="grid grid-3">
      <Stat label="Karşılama" hint={c.ratio !== null && c.ratio >= 1 ? 'Para yetiyor' : 'Birikecek ÷ gereken'}>{c.ratio === null ? '–' : `%${plain(Math.floor(c.ratio * 100), 0)}`}</Stat>
      <Stat label="Birikecek" hint={`${monthName(retireAt)}; gereken ${show(c.required)}`}>{show(c.projected)}</Stat>
      <Stat label="Sonunda" hint={end && end.value <= 0 ? 'Para bu ay biter' : `${plan.endAge} yaşında kalan`}>{!end ? '–' : end.value <= 0 ? monthName(end.month) : show(end.value)}</Stat></div>}
    <p className="field-hint">Planın değişmez; yalnız burada denenir. Bugünkü parayla. {Object.values(text).some(Boolean) && <button className="link" onClick={() => setText({ saving: '', spend: '', rate: '', age: '' })}><u>Plana dön</u></button>}</p></>
}

/** ABD fiyat artışının uzun ortalamaları: plandaki enflasyon varsayımını tartmak için. */
export function InflationAverages({ from }: { from: string }) {
  let last = from
  for (let i = 0; i < 6 && !longUsCpi(last); i++) last = shiftMonth(last, -1)
  const end = longUsCpi(last), rows = [5, 10, 20, 30, 50, 100].flatMap(years => { const start = longUsCpi(shiftMonth(last, -12 * years)); return start && end ? [{ years, rate: (end / start) ** (1 / years) - 1 }] : [] })
  if (!rows.length) return null
  return <><div className="table-wrap"><table className="table"><tbody>{rows.map(r => <tr key={r.years}><td><strong>Son {r.years} yıl</strong><small>Bugünkü 100 doların {r.years} yıl önceki karşılığı {plain(100 / (1 + r.rate) ** r.years, 0)} dolar</small></td><td className="n">Yılda %{plain(r.rate * 100, 1)}</td></tr>)}</tbody></table></div>
    <p className="field-hint">ABD tüketici fiyatları, {monthName(last)} sonuna kadar. Oranı Simülasyon sayfasındaki varsayımlardan değiştirebilirsin.</p></>
}
