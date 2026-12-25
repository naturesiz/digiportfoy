import { useMemo, useState } from 'react'
import { monthName, shortMonth, useData, useShow } from '../app/data'
import { TimeChart } from '../components/charts'
import { Card, Stat } from '../components/ui'
import { usCpi } from '../engine/cpi'
import { compact, plain, points as asPoints } from '../engine/numbers'
import type { RetirementPlan } from '../engine/plans'
import { readiness, readinessAhead, type Retirement } from '../engine/retirement'

const ratio = (v: number | null) => v === null ? '–' : '%' + plain(Math.max(0, v) * 100, 0)

/** Hedefe üç ayrı açıdan bakış: bugün, katkı durursa ve katkı sürerse; geçmişte ve ileride. */
export function ReadinessCard({ plan, r, alone }: { plan: RetirementPlan; r: Retirement; /** Evin hesaba katılmadığı plan. */ alone: { plan: RetirementPlan; r: Retirement } }) {
  const { results, plans } = useData(), { show, convert } = useShow()
  const [ahead, setAhead] = useState(false), [needed, setNeeded] = useState(false)
  const { past, change, next } = useMemo(() => { const p = readiness(results, plan, usCpi, plans, r.extraAt, alone.plan); return { past: p.months, change: p.change, next: readinessAhead(plan, r, alone) } }, [results, plans, plan, r, alone])
  const without = r.extraAt ? '; ev almadan' : '', alsoWithout = r.extraAt ? ', ev almadan' : '', now = next[0]!, list = ahead ? next : past
  // Emeklilik ayında birikim süresi kalmadığı için gereken katkı hesaplanmaz.
  const shown = needed ? list.filter(p => p.needed !== null) : list, last = past.at(-1)
  return <Card title="Hedefe ne kadar yaklaştın?">
    <div className="grid grid-3">
      <Stat label="Bugün emekli olsan" hint={`${plan.endAge} yaşına kadar gereken paranın elindeki kısmı${without}`}>{ratio(now.now)}</Stat>
      <Stat label="Hiç eklemesen" hint={`Bugünkü portföy ${monthName(plan.retireAt)} ayına kadar kendi başına büyürse${without}`}>{ratio(now.coast)}</Stat>
      <Stat label="Katkıyı sürdürsen" hint={now.needed === null ? 'Emeklilik ayı geldi' : `Ayda ${show(r.contribution)} ile; tam tutturmak için ${now.needed > 0 ? show(now.needed) : 'katkı gerekmiyor'}`}>{ratio(now.funding)}</Stat>
    </div>
    <div className="controls spaced section-gap">
      <div className="segmented" role="group" aria-label="Zaman"><button type="button" aria-pressed={!ahead} onClick={() => setAhead(false)}>Geçmiş aylar</button><button type="button" aria-pressed={ahead} onClick={() => setAhead(true)}>Emekliliğe kadar</button></div>
      <div className="segmented" role="group" aria-label="Ölçü"><button type="button" aria-pressed={!needed} onClick={() => setNeeded(false)}>Oranlar</button><button type="button" aria-pressed={needed} onClick={() => setNeeded(true)}>Gereken katkı</button></div>
    </div>
    {shown.length < 2 ? <p className="muted">Çizgi için iki ay gerekiyor.</p> : needed
      ? <TimeChart kind="line" label="Hedefi tutturmak için gereken aylık katkı" name="Gereken aylık katkı" format={compact} points={shown.map(p => ({ label: ahead ? p.month.slice(0, 4) : shortMonth(p.month), value: convert(p.needed!) ?? 0, tip: <><strong>Ayda {show(p.needed!)}</strong>{monthName(p.month)}</> }))} />
      : <TimeChart kind="line" label="Hedefin karşılanan kısmı" name="Katkıyı sürdürsen" format={v => '%' + plain(v, 0)}
        points={shown.map(p => ({ label: ahead ? p.month.slice(0, 4) : shortMonth(p.month), value: Math.max(0, p.funding ?? 0) * 100, tip: <><strong>Katkıyla {ratio(p.funding)}</strong>Hiç eklemesen {ratio(p.coast)}<br />O gün emekli olsan {ratio(p.now)}<br />{monthName(p.month)}</> }))}
        others={[{ name: 'Hiç eklemesen' + alsoWithout, values: shown.map(p => p.coast === null ? null : Math.max(0, p.coast) * 100) }, { name: 'O gün emekli olsan' + alsoWithout, values: shown.map(p => p.now === null ? null : Math.max(0, p.now) * 100) }]} />}
    <p className="field-hint">Bugünkü planına ve orta getiriye göre, enflasyon düşülmüş. %100, hedefe eşit para demektir; olasılık değildir.</p>
    {change && last && <><h3 className="section-title section-gap">Son ay ne değiştirdi? {monthName(change.to)}</h3><div className="table-wrap"><table className="table"><tbody>
      {([['Portföyün değişmesi', change.portfolio], ['Bir ayın daha geçmesi', change.time], ['Ortalama katkının değişmesi', change.contribution]] as const).map(([name, v]) => <tr key={name}><td>{name}</td><td className="n">{asPoints(v)}</td></tr>)}
      <tr><td><strong>Toplam</strong></td><td className="n"><strong>{asPoints(change.total)}</strong></td></tr></tbody></table></div></>}
  </Card>
}
