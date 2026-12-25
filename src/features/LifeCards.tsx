import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { monthName, shortMonth, useData, useShow } from '../app/data'
import { TimeChart } from '../components/charts'
import { Card, Money, Stat } from '../components/ui'
import { usCpi } from '../engine/cpi'
import { monthsBetween } from '../engine/finance'
import { lifePaths, type LifeMonth } from '../engine/life'
import { compact, plain, points as asPoints } from '../engine/numbers'
import { startSimulationPlan } from '../engine/phases'
import type { RetirementPlan } from '../engine/plans'
import { readiness, readinessAhead, type Retirement } from '../engine/retirement'
import { useHouse } from './useHouse'

const ratio = (v: number | null) => v === null ? '–' : '%' + plain(v * 100, 0)

/** Hedefe üç ayrı açıdan bakış: bugün, katkı durursa ve katkı sürerse; geçmişte ve ileride. */
export function ReadinessCard({ plan, r }: { plan: RetirementPlan; r: Retirement }) {
  const { results } = useData(), { show, convert } = useShow()
  const [ahead, setAhead] = useState(false), [needed, setNeeded] = useState(false)
  const { past, change, next } = useMemo(() => { const p = readiness(results, plan, usCpi); return { past: p.months, change: p.change, next: readinessAhead(plan, r) } }, [results, plan, r])
  const now = next[0]!, list = ahead ? next : past
  // Emeklilik ayında birikim süresi kalmadığı için gereken katkı hesaplanmaz.
  const shown = needed ? list.filter(p => p.needed !== null) : list, last = past.at(-1)
  return <Card title="Hedefe ne kadar yaklaştın?">
    <div className="grid grid-3">
      <Stat label="Bugün emekli olsan" hint={`${plan.endAge} yaşına kadar gereken paranın elindeki kısmı`}>{ratio(now.now)}</Stat>
      <Stat label="Hiç eklemesen" hint={`Bugünkü portföy ${monthName(plan.retireAt)} ayına kadar kendi başına büyürse`}>{ratio(now.coast)}</Stat>
      <Stat label="Katkıyı sürdürsen" hint={now.needed === null ? 'Emeklilik ayı geldi' : `Ayda ${show(r.contribution)} ile; tam tutturmak için ${now.needed > 0 ? show(now.needed) : 'katkı gerekmiyor'}`}>{ratio(now.funding)}</Stat>
    </div>
    <div className="controls spaced section-gap">
      <div className="segmented" role="group" aria-label="Zaman"><button type="button" aria-pressed={!ahead} onClick={() => setAhead(false)}>Geçmiş aylar</button><button type="button" aria-pressed={ahead} onClick={() => setAhead(true)}>Emekliliğe kadar</button></div>
      <div className="segmented" role="group" aria-label="Ölçü"><button type="button" aria-pressed={!needed} onClick={() => setNeeded(false)}>Oranlar</button><button type="button" aria-pressed={needed} onClick={() => setNeeded(true)}>Gereken katkı</button></div>
    </div>
    {shown.length < 2 ? <p className="muted">Çizgi için iki ay gerekiyor.</p> : needed
      ? <TimeChart kind="line" label="Hedefi tutturmak için gereken aylık katkı" name="Gereken aylık katkı" format={compact} points={shown.map(p => ({ label: ahead ? p.month.slice(0, 4) : shortMonth(p.month), value: convert(p.needed!) ?? 0, tip: <><strong>Ayda {show(p.needed!)}</strong>{monthName(p.month)}</> }))} />
      : <TimeChart kind="line" label="Hedefin karşılanan kısmı" name="Katkıyı sürdürsen" format={v => '%' + plain(v, 0)}
        points={shown.map(p => ({ label: ahead ? p.month.slice(0, 4) : shortMonth(p.month), value: (p.funding ?? 0) * 100, tip: <><strong>Katkıyla {ratio(p.funding)}</strong>Hiç eklemesen {ratio(p.coast)}<br />O gün emekli olsan {ratio(p.now)}<br />{monthName(p.month)}</> }))}
        others={[{ name: 'Hiç eklemesen', values: shown.map(p => p.coast === null ? null : p.coast * 100) }, { name: 'O gün emekli olsan', values: shown.map(p => p.now === null ? null : p.now * 100) }]} />}
    <p className="field-hint">Bugünkü planına ve orta getiriye göre, enflasyon düşülmüş. %100, hedefe eşit para demektir; olasılık değildir. Geçmiş aylarda katkı, o aya kadarki 24 ayın ortalamasıdır.</p>
    {change && last && <><h3 className="section-title section-gap">Son ay ne değiştirdi? {monthName(change.to)}</h3><div className="table-wrap"><table className="table"><tbody>
      {([['Portföyün değişmesi', change.portfolio], ['Bir ayın daha geçmesi', change.time], ['Ortalama katkının değişmesi', change.contribution]] as const).map(([name, v]) => <tr key={name}><td>{name}</td><td className="n">{asPoints(v)}</td></tr>)}
      <tr><td><strong>Toplam</strong></td><td className="n"><strong>{asPoints(change.total)}</strong></td></tr></tbody></table></div></>}
  </Card>
}

const NAMES = ['Temkinli', 'Orta', 'İyimser']
const WHEN = [['today', 'Bugün'], ['first', 'İlk uygun ay'], ['best', 'En dengeli ay'], ['safe', 'Rahat alım']] as const
const VIEWS = ['Toplam varlık', 'Yalnız portföy', 'Ev ve borç'] as const
/** Ev alınan ve alınmayan yol, bugünden planın bitiş yaşına kadar. */
export function LifeCard({ plan, r }: { plan: RetirementPlan; r: Retirement }) {
  const { plans, usdTry } = useData(), { show, convert } = useShow(), { plan: house, result } = useHouse()
  const [which, setWhich] = useState(1), [when, setWhen] = useState<typeof WHEN[number][0]>('first'), [view, setView] = useState(0)
  if (!house || !result || !usdTry) return <Card title="Ev alırsan hayat boyu ne değişir?"><p className="muted"><Link className="link" to="/analiz/ev"><u>Ev planını</u></Link> yazınca ev alınan ve alınmayan iki yol, {plan.endAge} yaşına kadar burada karşılaştırılır.</p></Card>
  const at = { today: result.today, first: result.first, best: result.best, safe: result.safe }, chosen = at[when] ?? result.nearest
  const inflation = plans.find(p => p.id === 'simulation')?.inflation ?? startSimulationPlan().inflation
  const all = lifePaths(plan, r, house, usdTry, { bought: chosen.index, annual: plan.returns[which]!, inflation }), end = all.at(-1)!
  const points = all.filter((_, i) => i % 12 === 0 || i === all.length - 1), age = (m: string) => Math.floor(monthsBetween(plan.birth, m) / 12)
  const total = (m: LifeMonth) => m.liquid + m.home - m.debt, line = (pick: (m: LifeMonth) => number) => points.map(m => convert(pick(m)))
  const paidOff = chosen.index + house.loanMonths, near = (i: number) => points.findIndex(m => m.month >= (all[i]?.month ?? '9'))
  const marks = [{ index: chosen.index ? near(chosen.index) : 0, label: 'Alım' }, { index: house.loan > 0 ? near(paidOff) : -1, label: 'Kredi biter' }, { index: near(r.months), label: 'Emeklilik' }].filter((m, i, list) => m.index > 0 && !list.slice(0, i).some(o => Math.abs(o.index - m.index) < points.length / 12))
  const stops = [['Alım ayı', chosen.index], ['Emeklilik', r.months], [`${plan.endAge} yaş`, all.length - 1]] as const, gone = all.find(m => m.liquid <= 0), goneWithout = all.find(m => m.without <= 0)
  const lowest = all.slice(chosen.index).reduce((a, b) => b.liquid < a.liquid ? b : a)
  const lines = [
    { name: 'Ev alırsan', pick: total, others: [{ name: 'Ev almazsan', values: line(m => m.without) }] },
    { name: 'Ev alırsan', pick: (m: LifeMonth) => m.liquid, others: [{ name: 'Ev almazsan', values: line(m => m.without) }] },
    { name: 'Evin değeri', pick: (m: LifeMonth) => m.home, others: [{ name: 'Kalan borç', values: line(m => m.debt) }, { name: 'Borçsuz kısmı', values: line(m => m.home - m.debt) }] },
  ][view]!
  return <Card title="Ev alırsan hayat boyu ne değişir?">
    <div className="controls spaced">
      <select className="select" style={{ width: 'auto' }} aria-label="Evin alındığı zaman" value={when} onChange={e => setWhen(e.target.value as typeof when)}>{WHEN.filter(([k]) => at[k]).map(([k, name]) => <option key={k} value={k}>{name}, {monthName(at[k]!.month)}</option>)}</select>
      <div className="segmented" role="group" aria-label="Hayat boyu getiri">{NAMES.map((n, i) => <button key={n} type="button" aria-pressed={which === i} onClick={() => setWhich(i)}>{n}</button>)}</div>
      <div className="segmented" role="group" aria-label="Hayat boyu gösterilen">{VIEWS.map((n, i) => <button key={n} type="button" aria-pressed={view === i} onClick={() => setView(i)}>{n}</button>)}</div>
    </div>
    <TimeChart kind="line" label="Ev alınan ve alınmayan yol" name={lines.name} format={compact} height={280} others={lines.others} marks={marks}
      points={points.map(m => ({ label: m.month.slice(0, 4), value: convert(lines.pick(m)) ?? 0, tip: <><strong>Alırsan {show(total(m))}</strong>Portföy {show(m.liquid)}<br />Ev {show(m.home)}, borç {show(m.debt)}<br />Almazsan {show(m.without)}<br />{m.instalment > 0 && <>Taksit {show(m.instalment)}, ödemediğin kira {show(m.rent)}<br /></>}{age(m.month)} yaş, {monthName(m.month)}</> }))} />
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Ev alınan ve alınmayan yolun karşılaştırması"><table className="table"><thead><tr><th /><th className="n">Almazsan</th><th className="n">Alırsan</th><th className="n wide">Evin borçsuz kısmı</th><th className="n">Fark</th></tr></thead>
      <tbody>{stops.map(([name, i]) => { const m = all[i] ?? end; return <tr key={name}><td><strong>{name}</strong><small>{monthName(m.month)}</small></td><td className="n">{show(m.without)}</td><td className="n">{show(m.liquid)}</td><td className="n wide">{show(m.home - m.debt)}</td><td className="n"><Money value={convert(total(m) - m.without)} signed /></td></tr> })}</tbody></table></div>
    <p className="field-hint">{gone ? `Ev alırsan portföy ${monthName(gone.month)} ayında biter. ` : `Ev alırsan portföyün en az olduğu ay ${monthName(lowest.month)}: ${show(lowest.liquid)}. `}{goneWithout && `Almazsan ${monthName(goneWithout.month)} ayında biter. `}Bugünkü parayla ve enflasyon düşülmüş getiriyle; Ev sayfası aynı yolu o ayın parasıyla ve ev planındaki getiriyle gösterdiği için oradaki tutarlar farklıdır. Emeklilikteki harcamanın kirayı içerdiği varsayılır; evin olunca kira cebinde kalır. “Alırsan” yalnız portföydür; “Fark” evin borçsuz kısmını da sayar. On yıldan sonra kira bugünkü parayla sabit sayılır. Ev satılmadıkça harcanabilir para değildir.</p>
  </Card>
}
