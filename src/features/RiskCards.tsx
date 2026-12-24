import { useState } from 'react'
import { useShow } from '../app/data'
import { Card, Field, Notice, NumberInput, Stat } from '../components/ui'
import { parseInput, plain } from '../engine/numbers'
import { currencyDays, gauges, type MeasuredRisk, type RiskModel } from '../engine/risk'

const BADGE = { good: ['badge-success', 'İyi'], fair: ['badge-warning', 'Orta'], poor: ['badge-danger', 'Zayıf'] } as const
/** Her göstergenin değeri, iyi aralığı ve bugünkü yeri. */
export function GaugesCard({ model, measured }: { model: RiskModel; measured: MeasuredRisk | null }) {
  return <Card title="Göstergeler iyi aralıkta mı?"><div className="table-wrap"><table className="table"><tbody>{gauges(model, measured).map(g => <tr key={g.label}>
    <td><strong>{g.label}</strong><small>{g.range}</small></td><td className="n">{g.percent ? plain(g.value * 100, 1) + '%' : plain(g.value, 2)}</td>
    <td className="n"><span className={'badge ' + BADGE[g.state][0]}>{BADGE[g.state][1]}</span></td></tr>)}</tbody></table></div>
    <p className="field-hint">Aralıklar Numbers dosyandaki Risk sayfasından ve genel kabullerden; kesin sınır değildir.</p></Card>
}

/** Birkaç gün içinde yalnız kurdan ne kadar oynama beklenir? */
export function CurrencyDaysCard({ volatility, liraUsd }: { volatility: number; liraUsd: number }) {
  const { show } = useShow()
  const [text, setText] = useState('2'), days = parseInput(text), ok = days !== null && days >= 1 && days <= 365
  const move = ok ? currencyDays(volatility, days) : 0
  return <Card title="Kur kaç günde ne kadar oynar?">
    <div className="form-grid spaced wide"><Field label="Gün sayısı">{id => <NumberInput id={id} value={text} onChange={setText} />}</Field></div>
    {ok ? <div className="grid grid-2">
      <Stat label="Beklenen oynama" hint="Üç seferin ikisinde bunun içinde kalır">%{plain(move * 100, 1)}</Stat>
      <Stat label="TL varlıklarına etkisi" hint={`TL’ye bağlı ${show(liraUsd)} için; dolar bu kadar artarsa`}>{show(-liraUsd * move / (1 + move))}</Stat>
    </div> : <Notice kind="error">1 ile 365 arasında bir gün sayısı yaz.</Notice>}
    <p className="field-hint">Kurun 2020’den beri ölçülen yıllık oynaklığından. Ani devalüasyonları göstermez.</p></Card>
}
