import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { monthName, useShow } from '../app/data'
import { TimeChart, type Band, type Line } from '../components/charts'
import { Card } from '../components/ui'
import { monthsBetween } from '../engine/finance'
import { compact, plain } from '../engine/numbers'
import { lifeMonth, PACES, useLifeChoice, useLifeMoney, type Life, type LifeSimulation, type When } from './useLife'

const pct = (v: number) => '%' + plain(v * 100, v > 0 && v < 0.01 || v > 0.99 && v < 1 ? 1 : 0)
const WHEN: Array<[Exclude<When, 'none'>, string]> = [['today', 'Bugün alırsam'], ['first', 'İlk uygun ayda alırsam'], ['best', 'En dengeli ayda alırsam'], ['safe', 'Rahat alırsam'], ['own', 'Kendi seçtiğim ayda']]
const PAGES = ['emeklilik', 'ev', 'simulasyon'] as const

/**
 * Üç sayfanın üstündeki ortak bölüm: aynı seçim, aynı yol, aynı üç cevap. Sayfalar bunun altında yalnız kendi ayrıntısını anlatır.
 * `extra` Simülasyon sayfasının grafiğe eklediği çizgilerdir.
 */
export function LifePlan({ life, sim, page, onEdit, extra, note }: {
  life: Life; sim: LifeSimulation | null; page: typeof PAGES[number]; onEdit: () => void
  extra?: (at: number[]) => { others: Line[]; tip: (k: number) => ReactNode }; note?: ReactNode
}) {
  const { show } = useShow(), { money, signedMoney, number, factor } = useLifeMoney(life), [whole, setWhole] = useState(true)
  const { base: { plan, r }, now, side, option, options, picked, which, nominal, pace, path, house } = life
  const age = (i: number) => Math.floor(r.age + i / 12 + 1e-9), end = path.length - 1, after = r.months < end
  const at = path.map((_, i) => i).filter(i => i % 12 === 0 || i === r.months || i === end).filter(i => whole || i <= r.months)
  const mine = (i: number) => side ? path[i]!.liquid : path[i]!.without, total = (i: number) => path[i]!.liquid + path[i]!.home - path[i]!.debt
  const more = extra?.(at), ready = sim?.life === life ? sim : null
  const list = ready?.now, slot = (i: number) => list!.at.indexOf(i), band = (name: string, low: number[], high: number[]): Band => ({ name, low: at.map(i => number(low[slot(i)]!, i)), high: at.map(i => number(high[slot(i)]!, i)) })
  const bands = list ? [...extra ? [band('10 sonuçtan 9’u', list.p5, list.p95)] : [], band('Sonuçların yarısı', list.p25, list.p75)] : []
  const near = (i: number) => at.findIndex(k => k >= i)
  const marks = [{ index: side && side.bought ? near(side.bought) : -1, label: 'Ev alımı' }, { index: side && house!.loan > 0 ? near(side.bought + house!.loanMonths) : -1, label: 'Kredi biter' }, { index: r.months && after ? at.indexOf(r.months) : -1, label: 'Emeklilik' },
    { index: plan.pension > 0 ? near(monthsBetween(r.month, plan.birth) + plan.pensionAge * 12) : -1, label: 'Emekli maaşı' }].filter((m, i, all) => m.index > 0 && !all.slice(0, i).some(o => o.index === m.index))

  const gone = path.findIndex((_, i) => mine(i) <= 0), ratio = now.r.cases[which]!.ratio, alone = r.cases[which]!.ratio
  const year = (i: number) => lifeMonth(life, i).slice(0, 4)
  const answers: Record<typeof PAGES[number], [string, ReactNode, ReactNode]> = {
    emeklilik: ['Emeklilik', gone >= 0 ? `Para ${year(gone)} yılında biter` : ratio === null || ratio >= 1 ? 'Para yetiyor' : 'Hedefin altında', <>{ratio === null ? 'Portföyden para gerekmiyor' : `Gerekenin ${pct(ratio)} kadarı birikir`}{side && alone !== null && `; ev almazsan ${pct(alone)}`}</>],
    ev: ['Ev', !house ? 'Plan yok' : !option ? options?.first ? 'Alınmıyor' : 'Koşullar tutmuyor' : option.index === 0 ? 'Bugün alınıyor' : monthName(option.month),
      !house ? 'Yazarsan alımın emekliliğe etkisi burada çıkar' : !side ? options?.first ? `En erken ${options.first.index ? monthName(options.first.month) : 'bugün'} alınabilir` : 'Hangisinin tutmadığı Ev sayfasında' : `Emeklilikte portföyün ${signedMoney(path[r.months]!.liquid - path[r.months]!.without, r.months)}, evle birlikte ${signedMoney(total(r.months) - path[r.months]!.without, r.months)}`],
    simulasyon: ['Dalgalanırsa', ready ? `${pct(ready.now.success)} olasılıkla yeter` : 'Hesaplanıyor', ready ? side ? `${plan.endAge} yaşına kadar; ev almazsan ${pct(ready.without.success)}` : `${plan.endAge} yaşına kadar` : 'Binlerce olası yol deneniyor'],
  }
  const group = (label: string, names: readonly string[], value: number, set: (i: number) => void) => <div className="segmented" role="group" aria-label={label}>{names.map((n, i) => <button key={n} type="button" aria-pressed={value === i} onClick={() => set(i)}>{n}</button>)}</div>
  return <Card title={`Bugünden ${plan.endAge} yaşına`} action={<button className="btn btn-sm btn-ghost" onClick={onEdit}>Varsayımlar</button>}>
    <div className="controls spaced">
      {group('Getiri varsayımı', PACES, which, i => useLifeChoice.setState({ which: i }))}
      {options && <select className="select" style={{ width: 'auto', maxWidth: '100%' }} aria-label="Ev alımı" value={picked} onChange={e => useLifeChoice.setState({ when: e.target.value as When })}>
        <option value="none">Ev almazsam</option>{WHEN.filter(([k]) => options[k]).map(([k, name]) => <option key={k} value={k}>{name}{k === 'today' ? '' : `, ${monthName(options[k]!.month)}`}</option>)}</select>}
      {group('Paranın değeri', ['Bugünkü para', 'O günün parası'], Number(nominal), i => useLifeChoice.setState({ nominal: i === 1 }))}
    </div>
    <nav className="grid grid-3 answers" aria-label="Aynı planın üç cevabı">{PAGES.map(id => { const [label, value, hint] = answers[id]
      return <Link key={id} to={'/analiz/' + id} className="card card-flat option" aria-current={id === page ? 'page' : undefined}><span className="stat-label">{label}</span><strong>{value}</strong><span className="field-hint">{hint}</span></Link> })}</nav>
    {r.months > 0 && after && <div className="controls spaced section-gap">{group('Grafiğin aralığı', ['Emekliliğe kadar', 'Bütün plan'], Number(whole), i => setWhole(i === 1))}</div>}
    <TimeChart kind="line" label="Bugünden planın sonuna portföy" name={side ? 'Ev alırsan portföy' : 'Portföy'} format={compact} height={300} bands={bands} marks={marks}
      others={[...side ? [{ name: 'Ev almazsan', values: at.map(i => number(path[i]!.without, i)) }] : [], ...more ? more.others : side ? [{ name: 'Ev alırsan, ev dahil', values: at.map(i => number(total(i), i)) }] : []]}
      points={at.map((i, k) => { const m = path[i]!, house = side?.at(i); return { label: m.month.slice(0, 4), value: number(mine(i), i), tip: <><strong>{money(mine(i), i)}</strong>
        {side && <>Ev dahil {money(total(i), i)}<br />Ev almazsan {money(m.without, i)}<br /></>}{house && house.debt > 0.5 && <>Borç {money(house.debt, i)}, taksit {money(house.instalment, i)}<br /></>}
        {list && <>Yarısı {money(list.p25[slot(i)]!, i)} ile {money(list.p75[slot(i)]!, i)} arası<br /></>}{more?.tip(k)}{age(i)} yaş, {monthName(m.month)}</> } })} />
    <p className="field-hint">{note}Çizgi, getiri her yıl aynı olursa: {r.months > 0 && <>emekliliğe kadar yılda %{plain((nominal ? (1 + pace.work) * factor(12) - 1 : pace.work) * 100, 1)}, </>}emeklilikte %{plain((nominal ? (1 + pace.rest) * factor(12) - 1 : pace.rest) * 100, 1)}{nominal ? '' : ', enflasyon düşülmüş'}. {r.months > 0 && <>İlk ay {show(r.contribution * pace.saving)} eklenir; maaş ve katkı {monthName(plan.retireAt)} ayında biter. </>}Emeklilikte ayda {show(now.plan.monthlySpend)} harcanır{side && !now.plan.homeSpend ? '; evin olunca kira cebinde kalır' : side ? ', ev alındığı için' : ''}. Emeklilik, Ev ve Simülasyon sayfaları bu hesabı kullanır.</p>
  </Card>
}
