import { useMemo, useState } from 'react'
import { amount, monthName, shortMonth, useData } from '../app/data'
import { TimeChart } from '../components/charts'
import { AnalysisHeader } from '../components/PlanForm'
import { Card, Field, Money, Notice, NumberInput, Rate, Stat } from '../components/ui'
import { shiftMonth } from '../engine/months'
import { compact, parseInput, percent, plain } from '../engine/numbers'
import { ForecastCard, DepositCard } from './ForecastCards'
import { ATA_GRAMS, euro, fairRates, FIRST_MONTH, goldGram, goldOunce, lastGoldMonth, longUsdTry, monthlyGold, monthRange, OUNCE, rateYears } from '../engine/world'

const SPANS = [['60', 'Son 5 yıl'], ['120', 'Son 10 yıl'], ['', '1993’ten beri']] as const
const FIRST_YEAR = Number(FIRST_MONTH.slice(0, 4))
const validMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m)

export default function GoldScreen() {
  const { unit } = useData()
  const [span, setSpan] = useState('120')
  const last = lastGoldMonth, now = goldGram(last, unit)!, before = goldGram(shiftMonth(last, -12), unit), rate = longUsdTry(last)
  const months = monthRange(span ? shiftMonth(last, 1 - Number(span)) : FIRST_MONTH, last).flatMap(m => { const price = goldGram(m, unit); return price ? [{ month: m, price }] : [] })
  return <>
    <AnalysisHeader title="Altın ve kur" subtitle={`${monthName(last)} ayına kadar, ay ortalamalarıyla`} />
    <div className="grid grid-tiles">
      <Stat label="Gram altın" hint={`Bir ons ${amount(now * OUNCE, unit)}`}>{amount(now, unit)}</Stat>
      <Stat label="Ata altın, yaklaşık" hint="İçindeki 6,61 gram saf altının değeri; kuyumcunun fiyatı bunun biraz üstündedir">{amount(now * ATA_GRAMS, unit)}</Stat>
      <Stat label="Bir yılda" hint={before ? `${monthName(shiftMonth(last, -12))} ortalaması ${amount(before, unit)}` : ''}><Rate value={before ? now / before - 1 : null} /></Stat>
      <Stat label="USD/TL ve EUR/TL" hint={`Euro ${euro(last) ? plain(euro(last)!, 4) : '–'} dolar`}>{rate ? plain(rate, 2) : '–'}{rate && euro(last) ? ` ve ${plain(rate * euro(last)!, 2)}` : ''}</Stat>
    </div>
    <Card title="Gram altının fiyatı">
      <div className="controls spaced"><Spans value={span} onChange={setSpan} label="Fiyat grafiğinin aralığı" /></div>
      <TimeChart kind="line" label="Gram altının ay ortalaması" format={compact} points={months.map(m => ({ label: shortMonth(m.month), value: m.price, tip: <><strong>{amount(m.price, unit)}</strong>{unit === 'USD' && <>Ons {amount(goldOunce(m.month)!, unit)}<br /></>}{monthName(m.month)}</> }))} />
    </Card>
    <MonthlyCard key={unit} />
    <FairCard />
    <ForecastCard />
    <DepositCard />
  </>
}

function Spans({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <div className="segmented" role="group" aria-label={label}>{SPANS.map(([key, text]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>)}</div>
}

function MonthlyCard() {
  const { unit } = useData()
  const [from, setFrom] = useState(shiftMonth(lastGoldMonth, -119)), [to, setTo] = useState(lastGoldMonth), [text, setText] = useState(unit === 'TRY' ? '5.000' : '200')
  const monthly = parseInput(text), ok = validMonth(from) && validMonth(to) && from <= to && from >= FIRST_MONTH && monthly !== null && monthly > 0
  const list = useMemo(() => ok ? monthlyGold(from, to, monthly, m => goldGram(m, unit)) : [], [ok, from, to, monthly, unit]), end = list.at(-1)
  const show = (v: number) => amount(v, unit)
  return <Card title="Her ay altın alsaydım">
    <div className="form-grid spaced wide">
      <Field label="İlk ay">{id => <input id={id} className="input" type="month" min={FIRST_MONTH} max={lastGoldMonth} value={from} onChange={e => setFrom(e.target.value)} />}</Field>
      <Field label="Son ay">{id => <input id={id} className="input" type="month" min={FIRST_MONTH} max={lastGoldMonth} value={to} onChange={e => setTo(e.target.value)} />}</Field>
      <Field label={`Her ay, ${unit === 'TRY' ? '₺' : '$'}`}>{id => <NumberInput id={id} value={text} onChange={setText} />}</Field>
    </div>
    {!ok || !end ? <Notice kind="error">{monthName(FIRST_MONTH)} ile {monthName(lastGoldMonth)} arasında iki ay ve sıfırdan büyük bir tutar yaz.</Notice> : <>
      <div className="grid grid-3">
        <Stat label="Eldeki altın" hint={`Ortalama gramı ${show(end.cost / end.grams)}`}>{plain(end.grams, 1)} gram</Stat>
        <Stat label="Değeri" hint={`Yatırılan ${show(end.cost)}`}>{show(end.value)}</Stat>
        <Stat label="Kâr" hint={percent(end.value / end.cost - 1)}><Money value={end.value - end.cost} signed /></Stat>
      </div>
      <TimeChart kind="line" label="Biriken altının değeri" name="Altının değeri" format={compact} others={[{ name: 'Yatırılan para', values: list.map(m => m.cost) }]}
        points={list.map(m => ({ label: shortMonth(m.month), value: m.value, tip: <><strong>{show(m.value)}</strong>Yatırılan {show(m.cost)}<br />{plain(m.grams, 1)} gram, gramı {show(m.price)}<br />{monthName(m.month)}</> }))} />
      <p className="field-hint">Alış satış farkı ve işçilik sayılmaz. Burada yazdıkların yalnız denemedir, kaydedilmez.</p></>}
  </Card>
}

function FairCard() {
  const [from, setFrom] = useState('2003-01')
  const list = useMemo(() => fairRates(from), [from]), years = rateYears(list).toReversed(), end = list.at(-1)
  if (!end) return null
  const gap = end.actual / end.fair - 1
  return <Card title="Dolar kuru enflasyona göre nerede olmalıydı?" action={<select className="select" style={{ width: 'auto' }} aria-label="Başlangıç yılı" value={from} onChange={e => setFrom(e.target.value)}>
    {Array.from({ length: Number(end.month.slice(0, 4)) - FIRST_YEAR }, (_, i) => `${FIRST_YEAR + i}-01`).map(m => <option key={m} value={m}>{m.slice(0, 4)} başı</option>)}</select>}>
    <TimeChart kind="line" label="USD/TL ve enflasyona göre kur" name="Gerçek kur" format={v => plain(v, v < 10 ? 1 : 0)} others={[{ name: 'Enflasyona göre', values: list.map(r => r.fair) }]}
      points={list.map(r => ({ label: shortMonth(r.month), value: r.actual, tip: <><strong>{plain(r.actual, 2)}</strong>Enflasyona göre {plain(r.fair, 2)}<br />{monthName(r.month)}</> }))} />
    <p className="field-hint">{monthName(from)} ayındaki kur, Türkiye ile ABD enflasyonunun farkı kadar artsaydı {monthName(end.month)} ayında {plain(end.fair, 2)} olurdu; gerçeği {plain(end.actual, 2)}. Dolar buna göre {gap < 0 ? 'ucuz' : 'pahalı'}, fark {percent(gap)}. Sonuç seçtiğin başlangıç yılına çok bağlıdır; kurun gideceği yeri söylemez.</p>
    <details><summary className="btn btn-ghost btn-sm">Yıl yıl</summary><div className="table-wrap" tabIndex={0} role="group" aria-label="Yıllara göre kur"><table className="table">
      <thead><tr><th>Yıl</th><th className="n">TL enflasyonu</th><th className="n">Dolar enflasyonu</th><th className="n">Enflasyona göre kur</th><th className="n">Gerçek kur</th><th className="n">Fark</th><th className="n">Cari denge, GSYH</th></tr></thead>
      <tbody>{years.map(y => <tr key={y.year}><td><strong>{y.year}</strong><small>{monthName(y.month).split(' ')[0]}</small></td><td className="n">{y.turkey === null ? '–' : plain(y.turkey * 100, 1) + '%'}</td><td className="n">{y.america === null ? '–' : plain(y.america * 100, 1) + '%'}</td>
        <td className="n">{plain(y.fair, 2)}</td><td className="n">{plain(y.actual, 2)}</td><td className="n"><Rate value={y.actual / y.fair - 1} /></td><td className="n">{y.balance === null ? '–' : <Rate value={y.balance / 100} />}</td></tr>)}</tbody></table></div></details>
  </Card>
}
