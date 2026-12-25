import { useState } from 'react'
import { monthName, shortMonth, useData } from '../app/data'
import { TimeChart } from '../components/charts'
import { Card } from '../components/ui'
import { usCpi } from '../engine/cpi'
import { nasdaqChange, trCpi } from '../engine/market'
import { shiftMonth } from '../engine/months'
import { plain } from '../engine/numbers'
import { versusMarket } from '../engine/periods'
import { goldChange, sp500Change } from '../engine/world'

/** Portföyün katkısız getirisi, seçilen ölçülerle aynı yerden başlatılır. */
export function VersusCard() {
  const { view: results, unit, lira } = useData()
  const [on, setOn] = useState<readonly string[]>(['Nasdaq', 'Enflasyon'])
  if (results.length < 2) return null
  // TL seçiliyken dolarla ölçülen getirilere doların o ayki artışı da eklenir.
  const inUnit = (change: (m: string) => number | null) => (m: string) => {
    const c = change(m)
    if (unit === 'USD' || c === null) return c
    const now = lira?.end(m), before = lira?.end(shiftMonth(m, -1))
    return now && before ? (1 + c) * now / before - 1 : null
  }
  const cpi = unit === 'TRY' ? trCpi : usCpi, inflation = (m: string) => { const now = cpi(m), before = cpi(shiftMonth(m, -1)); return now && before ? now.value / before.value - 1 : null }
  const all = [{ name: 'Nasdaq', change: inUnit(nasdaqChange) }, { name: 'S&P 500', change: inUnit(sp500Change) }, { name: 'Altın', change: inUnit(goldChange) }, { name: 'Enflasyon', change: inflation }]
  const chosen = all.filter(s => on.includes(s.name)), versus = versusMarket(results, chosen.map(s => s.change))
  const known = versus.findLast(v => v.others.every(o => o !== null))
  const toggle = (name: string) => setOn(list => list.includes(name) ? list.filter(n => n !== name) : [...list, name].slice(-3))
  return <Card title="Piyasa ve enflasyonla karşılaştırma">
    <div className="controls spaced" role="group" aria-label="Karşılaştırılanlar">{all.map(s => <button key={s.name} type="button" className="chip" aria-pressed={on.includes(s.name)} onClick={() => toggle(s.name)}>{s.name}</button>)}</div>
    <TimeChart kind="line" label="Portföy ve karşılaştırılanlar; başlangıç 100" name="Portföy" format={v => plain(v, 0)} others={chosen.map((s, i) => ({ name: s.name, color: s.name === 'Altın' ? 'var(--c-cat-4)' : undefined, values: versus.map(v => v.others[i]!) }))}
      points={versus.map(v => ({ label: shortMonth(v.month), value: v.own, tip: <><strong>{plain(v.own, 1)}</strong>{chosen.map((s, i) => <span key={s.name}>{s.name} {v.others[i] == null ? '–' : plain(v.others[i], 1)}<br /></span>)}{monthName(v.month)}</> }))} />
    <p className="field-hint">Başlangıçta hepsi 100. Katkılar sayılmaz.{known && chosen.length > 0 && ` ${monthName(known.month)} sonunda 100 ${unit === 'TRY' ? 'lira' : 'dolar'} portföyünde ${plain(known.own, 0)}, ${chosen.map((s, i) => `${s.name}: ${plain(known.others[i]!, 0)}`).join(', ')}.`} En çok üç çizgi birlikte görünür. Altın ay ortalamasıdır; borsa endekslerinde temettü yoktur.</p>
  </Card>
}
