import { useState } from 'react'
import { monthName, shortMonth } from '../app/data'
import { Matrix, TimeChart } from '../components/charts'
import { ScatterChart } from '../components/diagrams'
import { toneColor } from '../components/scale'
import { Card, Money } from '../components/ui'
import type { CashMonth } from '../engine/cashflow'
import type { MonthResult } from '../engine/months'
import { compact, percent, plain } from '../engine/numbers'
import type { V6Score } from '../engine/scoreV6'
import { axes, MEASURES, runwayMonths, scoreTone, totalGrowth, type ScoreMonth } from '../engine/scoreMap'

const NAMES = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']
const PARTS = [['saving', 'Birikim'], ['invest', 'Yatırım'], ['expense', 'Gider artışı']] as const

/** Yıl yıl, ay ay skor. `cash` seçilen para birimindedir. */
export function ScoreMap({ list, cash }: { list: ScoreMonth[]; cash: CashMonth[] }) {
  const hasNew = list.some(m => m.v6)
  const [kind, setKind] = useState<'v6' | 'old'>(hasNew ? 'v6' : 'old')
  const [picked, setPicked] = useState<string | null>(null)
  const byMonth = new Map(list.map(m => [m.month, m])), years = [...new Set(list.map(m => m.month.slice(0, 4)))].reverse()
  const score = (m: ScoreMonth) => kind === 'v6' ? m.v6 : m.old
  const month = byMonth.get(picked ?? '') ?? list.findLast(m => score(m)) ?? list.at(-1)!
  const now = score(month), before = list[list.indexOf(month) - 1], money = cash.find(m => m.month === month.month)
  const first = list.find(m => m.v6)?.month
  return <Card title="Isı haritası: ay ay skor" action={hasNew && <div className="segmented" role="group" aria-label="Hangi skor">
    <button type="button" aria-pressed={kind === 'v6'} onClick={() => setKind('v6')}>Yeni</button><button type="button" aria-pressed={kind === 'old'} onClick={() => setKind('old')}>Mevcut</button></div>}>
    {years.map(year => <section key={year} aria-label={`${year} skor haritası`}><h3 className="heat-year">{year}</h3><div className="heat">
      {NAMES.map((name, i) => {
        const key = `${year}-${String(i + 1).padStart(2, '0')}`, m = byMonth.get(key), s = m && score(m)
        if (!m) return <span key={key} className="heat-cell heat-empty"><small>{name}</small></span>
        return <button key={key} type="button" className="heat-cell" aria-pressed={m === month} style={s ? { background: toneColor(scoreTone(s.score)) } : undefined} onClick={() => setPicked(key)}
          aria-label={`${monthName(key)}: ${s ? `skor ${plain(s.score, 1)}, ${s.label}` : 'skor yok'}`}>
          <small>{name}</small><strong>{s ? plain(s.score, 1) : '–'}</strong><small>P {percent(m.growth)}</small><small>G {percent(m.gain)}</small></button>
      })}</div></section>)}
    <p className="legend"><span><i className="heat-key" style={{ background: toneColor(-1) }} />Zayıf</span><span><i className="heat-key" style={{ background: toneColor(0) }} />5 civarı</span><span><i className="heat-key" style={{ background: toneColor(1) }} />Güçlü</span></p>
    <p className="field-hint">Büyük sayı skor, P portföyün o ayki büyümesi, G yatırım getirisi (dolar bazında). Bir aya dokun, ayrıntısı aşağıda açılsın.
      {kind === 'v6' && first && ` Yeni skor altı aylık geçmişe baktığı için ${monthName(first)} ayında başlar.`}</p>
    <div className="card card-flat" style={{ marginTop: 'var(--space-4)' }} aria-live="polite">
      <strong>{monthName(month.month)}{now && `: ${plain(now.score, 2)}, ${now.label}`}</strong>
      {money ? <div className="heat-facts">
        <span><small>Maaştan artan</small><Money value={money.saving} signed /></span><span><small>Yatırımdan gelen</small><Money value={money.invest} signed /></span>
        <span><small>Gider</small><Money value={money.expenses} /></span><span><small>Toplam etki</small><Money value={money.cash} signed /></span></div> : <p className="muted">Bu ayın maaşı ya da gideri yazılmamış.</p>}
      {kind === 'v6' && month.v6 && <p className="field-hint">{PARTS.map(([key, label]) => { const value = month.v6!.parts[key], change = before?.v6 ? value - before.v6.parts[key] : 0
        return `${label} ${plain(value, 1)}${Math.abs(change) < 0.05 ? '' : ` (önceki aya göre ${change > 0 ? '+' : '−'}${plain(Math.abs(change), 1)})`}` }).join(', ')}</p>}
    </div>
  </Card>
}

/** Numbers'taki renkli Skor tablosu: satırda ay, sütunda ölçü. */
export function MeasureMap({ list }: { list: ScoreMonth[] }) {
  const [all, setAll] = useState(false), known = list.filter(m => m.cash), shown = (all ? known : known.slice(-12)).toReversed()
  return <Card title="Isı haritası: ay ay ölçüler" action={known.length > 12 && <div className="segmented" role="group" aria-label="Kaç ay">
    <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>Son 12 ay</button><button type="button" aria-pressed={all} onClick={() => setAll(true)}>Hepsi</button></div>}>
    <Matrix label="Aylara göre ölçüler" corner="Ay" columns={MEASURES.map(c => ({ text: c.label + (c.percent ? ', %' : '') }))}
      rows={shown.map(m => ({ text: shortMonth(m.month).replace(' ', '\u00a0'), cells: MEASURES.map(c => { const v = c.value(m); return { text: v === null ? '–' : plain(c.percent ? v * 100 : v, c.digits), tone: v === null ? 0 : c.tone(v) } }) }))} />
    <p className="field-hint">Yeşil hedefin üstünde, kırmızı altında; renk koyulaştıkça hedeften uzaklaşır. Hedefler aşağıdaki karttadır.</p></Card>
}

export function AxesCard({ scores }: { scores: V6Score[] }) {
  if (scores.length < 2) return null
  const rows = scores.map(axes)
  return <Card title="Yeni skoru hangi eksen çekiyor?"><TimeChart kind="line" label="Skorun üç ekseni" name="Birikim" format={v => plain(v, 2)} range={[0, 1]}
    others={[{ name: 'Yatırım', values: rows.map(r => r.invest) }, { name: 'Gider artışı', values: rows.map(r => r.expense) }]}
    points={scores.map((s, i) => ({ label: shortMonth(s.month), value: rows[i]!.saving, tip: <><strong>Birikim {plain(rows[i]!.saving, 2)}</strong>Yatırım {plain(rows[i]!.invest, 2)}<br />Gider artışı {plain(rows[i]!.expense, 2)}<br />{monthName(s.month)}</> }))} />
    <p className="field-hint">0,5 tam hedefte demektir; üstü iyi, altı zayıf. Aynı düşük skorun nedeni her ay farklı olabilir.</p></Card>
}

export function GrowthCards({ results, cash }: { results: MonthResult[]; cash: CashMonth[] }) {
  const growth = totalGrowth(results), runway = runwayMonths(results, cash)
  return <div className="grid grid-2">
    {growth.length > 1 && <Card title="Portföyün toplam büyümesi, %"><TimeChart kind="line" label="Portföyün toplam büyümesi" format={compact}
      points={growth.map(g => ({ label: shortMonth(g.month), value: g.value * 100, tip: <><strong>{percent(g.value, 0)}</strong>{monthName(g.month)}</> }))} />
      <p className="field-hint">İlk açılıştan bu yana, eklediğin para dahil, dolar bazında.</p></Card>}
    {runway.length > 1 && <Card title="Portföy kaç yıllık gideri karşılar?"><TimeChart kind="line" label="Portföyün karşıladığı yıl" format={v => plain(v, 1)}
      points={runway.map(r => ({ label: shortMonth(r.month), value: r.value, tip: <><strong>{plain(r.value, 1)} yıl</strong>{monthName(r.month)}</> }))} />
      <p className="field-hint">Portföy ÷ son 12 ayın gideri; getiri ve gider artışı sayılmaz.</p></Card>}
  </div>
}

export function ScoreScatter({ pairs }: { pairs: Array<{ month: string; score: number; rate: number }> }) {
  if (pairs.length < 3) return null
  return <Card title="Skor yüksekken yatırım da kazandırdı mı?">
    <ScatterChart label="Her ayın skoru ve yatırım getirisi" range={[0, 10]} xName="Skor" yName="Getiri, %" format={v => plain(v, 0)}
      dots={pairs.map((p, i) => ({ x: p.score, y: p.rate * 100, strong: i === pairs.length - 1, tip: <><strong>{monthName(p.month)}</strong>Skor {plain(p.score, 1)}<br />Getiri {percent(p.rate)}</> }))} />
    <p className="field-hint">Her nokta bir ay, koyu olan son ay; getiri dolar bazında. Sağ üst hem skorun hem getirinin iyi olduğu aylar.</p></Card>
}
