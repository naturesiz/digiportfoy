import { useState } from 'react'
import { amount, dateName, useData } from '../app/data'
import { Card, Field, Money, Notice, Stat } from '../components/ui'
import { plain } from '../engine/numbers'
import { computePositions, totals } from '../engine/positions'
import { periodReport, type Tally } from '../engine/trades'
import { isIsoDate } from '../engine/types'

/** Seçilen iki gün arasında ne girdi, ne çıktı, ne alındı, ne satıldı? */
export function PeriodCard() {
  const { transactions, assets, unit, usdTry, today } = useData(), first = transactions.reduce((m, t) => t.date < m ? t.date : m, today), year = Number(today.slice(0, 4))
  const spans: Array<[string, string, string]> = [['Bu yıl', `${year}-01-01`, today], [`${year - 1}`, `${year - 1}-01-01`, `${year - 1}-12-31`], ['Son 12 ay', new Date(Date.parse(today) - 365 * 864e5).toISOString().slice(0, 10), today], ['Baştan beri', first, today]]
  const [range, setRange] = useState<[string, string]>([spans[0]![1], today]), [from, to] = range
  if (!transactions.length) return null
  const ok = isIsoDate(from) && isIsoDate(to) && from <= to, r = ok ? periodReport(transactions, assets, from, to, unit) : null
  const value = totals(computePositions(transactions, assets, unit, undefined, usdTry)).value, text = (v: number) => amount(v, unit)
  const row = (name: string, t: Tally) => <tr key={name}><td><strong>{name}</strong></td><td className="n">{plain(t.count)}</td><td className="n">{text(t.sum)}</td></tr>
  return <Card title="Tarih aralığı raporu">
    <div className="controls spaced"><div className="segmented" role="group" aria-label="Hazır aralıklar">{spans.map(([name, a, b]) => <button key={name} type="button" aria-pressed={from === a && to === b} onClick={() => setRange([a, b])}>{name}</button>)}</div></div>
    <div className="form-grid spaced wide">
      <Field label="İlk gün">{id => <input id={id} className="input" type="date" max={today} value={from} onChange={e => setRange([e.target.value, to])} />}</Field>
      <Field label="Son gün">{id => <input id={id} className="input" type="date" max={today} value={to} onChange={e => setRange([from, e.target.value])} />}</Field>
    </div>
    {r ? <>
      <div className="grid grid-2">
        <Stat label="Net para girişi" hint="Yatırılan − çekilen"><Money value={r.deposit.sum - r.withdraw.sum} signed /></Stat>
        <Stat label="Satışların sonucu" hint="Maliyet ve komisyon düşülmüş"><Money value={r.realised} signed /></Stat>
        <Stat label="Komisyon" hint={`${plain(r.buy.count + r.sell.count)} alım satım`}>{text(r.fees)}</Stat>
        <Stat label="Temettü" hint={value > 0 && r.income.sum ? `Eldeki ürünlerin %${plain(r.income.sum / value * 100, 1)} kadarı` : 'Bu aralıkta'}>{text(r.income.sum)}</Stat>
      </div>
      <div className="table-wrap"><table className="table" aria-label="Aralıktaki hareketler"><thead><tr><th>Hareket</th><th className="n">Sayı</th><th className="n">Tutar</th></tr></thead>
        <tbody>{row('Para yatırma', r.deposit)}{row('Para çekme', r.withdraw)}{row('Alış', r.buy)}{row('Satış', r.sell)}{row('Temettü', r.income)}</tbody></table></div>
      <p className="field-hint">{dateName(from)} ile {dateName(to)} arası, iki gün de dahil. Tutarlar her işlemin kendi gününün kuruyla çevrilir. Temettüyle alınan hisseyi bir temettü, bir de alış olarak yaz; ikisi de burada sayılır.{r.unknown > 0 && ` ${r.unknown} kaydın o günkü kuru yazılmadığı için tutarı girmedi.`}</p>
    </> : <Notice kind="error">İki gün seç; ilki sonrakinden önce olsun.</Notice>}
  </Card>
}
