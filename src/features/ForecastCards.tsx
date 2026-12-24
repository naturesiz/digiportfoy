import { useState } from 'react'
import { monthName, shortMonth, useData } from '../app/data'
import { TimeChart } from '../components/charts'
import { Card, Field, Notice, NumberInput, Rate } from '../components/ui'
import { usdTryRates } from '../engine/market'
import { shiftMonth } from '../engine/months'
import { parseInput, plain } from '../engine/numbers'
import { depositBreakEven, firstHomeQuarter, homeGrowth, lastHomeQuarter, lastTrMonth, linearFit, longTrCpi, longUsdTry, monthRange, yearlyRise } from '../engine/world'

const AHEAD = 24, lastRate = Object.keys(usdTryRates).sort().at(-1)!
const SERIES = [
  { name: 'USD/TL', last: lastRate, value: longUsdTry, text: (v: number) => plain(v, 2) },
  { name: 'TL enflasyonu', last: lastTrMonth, value: (m: string) => { const v = yearlyRise(longTrCpi, m); return v === null ? null : v * 100 }, text: (v: number) => '%' + plain(v, 1) },
]
/** Son yılların düz çizgisi iki yıl ileri uzatılır. */
export function ForecastCard() {
  const [which, setWhich] = useState(0), [years, setYears] = useState(3)
  const s = SERIES[which]!, months = monthRange(shiftMonth(s.last, 1 - years * 12), s.last), values = months.map(m => s.value(m) ?? 0), fit = linearFit(values)
  if (!fit) return null
  const all = [...months, ...Array.from({ length: AHEAD }, (_, i) => shiftMonth(s.last, i + 1))]
  // Enflasyon çizgisi aşağı gidiyorsa sıfırın altı gösterilmez.
  const line = all.map((_, i) => Math.max(0, fit.at(i))), at = (ahead: number) => line[months.length - 1 + ahead]!
  return <Card title="Bugünkü gidiş sürerse">
    <div className="controls spaced"><div className="segmented" role="group" aria-label="Tahmin edilen">{SERIES.map((x, i) => <button key={x.name} type="button" aria-pressed={which === i} onClick={() => setWhich(i)}>{x.name}</button>)}</div>
      <div className="segmented" role="group" aria-label="Kaç yıla bakılsın">{[1, 2, 3, 5].map(y => <button key={y} type="button" aria-pressed={years === y} onClick={() => setYears(y)}>{y} yıl</button>)}</div></div>
    <TimeChart kind="line" label={`${s.name} ve doğrusal tahmin`} name={s.name} format={v => which ? '%' + plain(v, 0) : plain(v, 0)} others={[{ name: 'Düz çizgi', values: line }]}
      points={all.map((m, i) => ({ label: shortMonth(m), value: values[i] ?? null, tip: <><strong>{values[i] === undefined ? `Tahmin ${s.text(line[i]!)}` : s.text(values[i]!)}</strong>{values[i] !== undefined && <>Çizgi {s.text(line[i]!)}<br /></>}{monthName(m)}</> }))} />
    <p className="field-hint">Son {years} yılın düz çizgisi uzatılırsa {monthName(shiftMonth(s.last, 12))} ayında {s.text(at(12))}, {monthName(shiftMonth(s.last, 24))} ayında {s.text(at(24))}. Bu yalnız geçmişin uzatılmış hâlidir; kurun ya da enflasyonun ne yapacağını bilmez.</p>
  </Card>
}

/** TL mevduat ile doları karşılaştırır: kur nereyi aşarsa dolar daha iyi olurdu? */
export function DepositCard() {
  const { usdTry } = useData()
  const [text, setText] = useState({ annual: '35', tax: '17,5', rate: '' })
  const annual = parseInput(text.annual), tax = parseInput(text.tax), rate = text.rate.trim() ? parseInput(text.rate) : usdTry
  const ok = annual !== null && annual > 0 && annual < 500 && tax !== null && tax >= 0 && tax < 100 && rate !== null && rate > 0
  const field = (key: keyof typeof text, label: string, hint: string) => <Field label={label} hint={hint}>{id => <NumberInput id={id} value={text[key]} onChange={v => setText(t => ({ ...t, [key]: v }))} />}</Field>
  return <Card title="Mevduat mı, dolar mı?">
    <div className="form-grid spaced wide">{field('annual', 'Yıllık mevduat faizi, %', 'Bankanın verdiği oran')}{field('tax', 'Stopaj, %', 'Vadeye göre değişir')}{field('rate', 'Bugünkü USD/TL', usdTry ? `Boşsa ${plain(usdTry, 2)}` : 'Kuru yaz')}</div>
    {!ok ? <Notice kind="error">Faizi, stopajı ve kuru yaz.</Notice> : <div className="table-wrap"><table className="table"><thead><tr><th>Vade</th><th className="n">Net kazanç</th><th className="n">Başa baş kur</th></tr></thead>
      <tbody>{[32, 92, 181, 365].map(days => { const b = depositBreakEven(annual / 100, tax / 100, rate, days); return <tr key={days}><td><strong>{days} gün</strong></td><td className="n"><Rate value={b.gain} /></td><td className="n"><strong>{plain(b.rate, 2)}</strong></td></tr> })}</tbody></table></div>}
    <p className="field-hint">Vade sonunda dolar başa baş kurun altındaysa mevduat, üstündeyse dolar kazandırmış olur. Faiz ve stopaj örnektir; bankandaki oranı yaz. Alış satış farkı sayılmaz.</p></Card>
}

/** Ev fiyatlarının uzun ortalamaları: ev planındaki değer artışını tartmak için. */
export function HomePricesCard() {
  const rows = [1, 3, 5, 10, 15].flatMap(y => homeGrowth(y) ?? [])
  if (!rows.length) return null
  return <Card title="Ev fiyatları geçmişte ne kadar arttı?"><div className="table-wrap" tabIndex={0} role="group" aria-label="Ev fiyatlarının yıllık artışı"><table className="table"><thead><tr><th>Yıllık ortalama</th><th className="n">Türkiye, TL</th><th className="n">Enflasyon düşünce</th><th className="n">Türkiye, dolar</th><th className="n">ABD, dolar</th><th className="n">ABD, enflasyon düşünce</th></tr></thead>
    <tbody>{rows.map(r => <tr key={r.years}><td><strong>Son {r.years} yıl</strong></td><td className="n"><Rate value={r.nominal} /></td><td className="n"><Rate value={r.real} /></td><td className="n"><Rate value={r.usd} /></td><td className="n"><Rate value={r.america} /></td><td className="n"><Rate value={r.americaReal} /></td></tr>)}</tbody></table></div>
    <p className="field-hint">BIS konut fiyat endeksi, {monthName(lastHomeQuarter)} sonuna kadar. Türkiye serisi {monthName(firstHomeQuarter)} ayında başlıyor; 20 ve 25 yıllık ortalama bu yüzden yok. Plandaki “evin yıllık değer artışı” dolar olduğu için üçüncü sütunla karşılaştır.</p></Card>
}
