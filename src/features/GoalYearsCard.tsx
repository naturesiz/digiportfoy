import { useState } from 'react'
import { monthName, useData, useShow } from '../app/data'
import { PlanDialog } from '../components/PlanForm'
import { Card } from '../components/ui'
import { savePlan } from '../db/repo'
import { goalYears } from '../engine/goal'
import type { MonthResult } from '../engine/months'
import { plain } from '../engine/numbers'
import type { GoalPlan } from '../engine/plans'

/** Hedefe göre önümüzdeki yirmi yıl; istenen yıla ayrı getiri yazılabilir. `last` dolardır. */
export function GoalYearsCard({ last, plan }: { last: MonthResult; plan: GoalPlan }) {
  const { show } = useShow(), work = useData().plans.find(p => p.id === 'retirement')?.retireAt ?? null, until = work && work > last.month ? work : null
  const [editing, setEditing] = useState(false), [full, setFull] = useState(false), rows = goalYears(last, plan, until)
  return <Card title="Önümüzdeki yıllar" action={<button className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>Yılların getirisi</button>}>
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Hedefe göre önümüzdeki yıllar"><table className="table"><thead><tr><th>Yıl</th><th className="n">Getiri</th><th className="n">Yıl başı</th><th className="n">Kazanç</th><th className="n">Birikim</th><th className="n">Aylık kazanç</th><th className="n">Yıl sonu</th></tr></thead>
      <tbody>{rows.slice(0, full ? undefined : 6).map(y => <tr key={y.year}><td><strong>{y.year}</strong>{y.months < 12 && <small>{until?.startsWith(y.year) ? `${monthName(until)} sonuna kadar` : `Kalan ${y.months} ay`}</small>}</td><td className="n">%{plain(y.rate * 100, 1)}{plan.yearRates?.[y.year] !== undefined && <small>Ayrıca yazdın</small>}</td>
        <td className="n">{show(y.open)}</td><td className="n">{show(y.gain)}</td><td className="n">{show(y.saved)}</td><td className="n">{show(y.gain / y.months)}</td><td className="n"><strong>{show(y.close)}</strong></td></tr>)}</tbody></table></div>
    {rows.length > 6 && <button className="btn btn-sm btn-ghost" aria-expanded={full} onClick={() => setFull(!full)}>{full ? 'Kısalt' : until ? `Emekliliğe kadar göster (${rows.at(-1)!.year})` : `${rows.at(-1)!.year} yılına kadar göster`}</button>}
    <p className="field-hint">Bugünkü portföyünden başlar; yıllık getiri hedefin ve aylık birikimin sürerse. O günün parasıyladır, enflasyon düşülmez.{until && ` Maaş ve birikim ${monthName(until)} sonunda biter; sonrası Emeklilik sayfasındadır.`}</p>
    {editing && <PlanDialog title="Yılların getirisi" note={`Boş bıraktığın yılda genel hedefin geçerli: %${plain(plan.yearReturn * 100, 1)}.`} onClose={() => setEditing(false)}
      specs={rows.map(y => ({ key: y.year, label: `${y.year} getirisi, %`, kind: 'rate' as const, empty: true, signed: true }))} initial={plan.yearRates ?? {}}
      onSave={(v: Record<string, number | null>) => {
        const kept = Object.entries({ ...plan.yearRates, ...v }).filter((e): e is [string, number] => typeof e[1] === 'number')
        return savePlan({ ...plan, yearRates: Object.fromEntries(kept), updatedAt: Date.now() })
      }} />}
  </Card>
}
