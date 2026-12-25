import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { amount, monthName, useData } from '../app/data'
import { Matrix, TimeChart } from '../components/charts'
import { StackChart } from '../components/diagrams'
import { AnalysisHeader, FromFile, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Empty, Field, FoldCard, Money, Stat } from '../components/ui'
import { savePlan } from '../db/repo'
import { monthsBetween } from '../engine/finance'
import { loanOptions, rateFxGrid, rateLoanGrid, rentVersusLoan, type CheckId, type HouseMonth, type HouseResult, type HouseStart, type StrategyId } from '../engine/house'
import { buyingYears } from '../engine/life'
import { simulate, type Simulation } from '../engine/monteCarlo'
import { shiftMonth } from '../engine/months'
import { compact, plain } from '../engine/numbers'
import { inflationOf } from '../engine/phases'
import type { HousePlan } from '../engine/plans'
import { HomePricesCard } from './ForecastCards'
import { LifePlan } from './LifePlan'
import { PhasesCard } from './PhasesCard'
import { useHouse } from './useHouse'
import { lifeMonth, useLife, useLifeChoice, useLifeMoney, useLifeSimulation, type Life } from './useLife'
import { useVolatility } from './useVolatility'

type Key = Exclude<keyof HousePlan, 'id' | 'updatedAt'>
const SPECS: ReadonlyArray<Spec<Key>> = [
  { key: 'homeValue', label: 'Evin değeri, $', kind: 'number', hint: 'Bugünkü fiyatı' }, { key: 'downPayment', label: 'Peşinat ve masraflar, $', kind: 'number' },
  { key: 'loan', label: 'Kredi, $', kind: 'number' }, { key: 'loanMonths', label: 'Kredi vadesi, ay', kind: 'number' },
  { key: 'loanRate', label: 'Aylık kredi faizi, %', kind: 'rate' }, { key: 'rentTl', label: 'Bugünkü aylık kira, ₺', kind: 'number' },
  { key: 'rentGrowth', label: 'Yıllık kira artışı, %', kind: 'rate', signed: true }, { key: 'fxGrowth', label: 'Doların yıllık artışı, %', kind: 'rate', signed: true },
  { key: 'homeGrowth', label: 'Evin yıllık değer artışı, %', kind: 'rate', signed: true, hint: 'Dolar olarak; beklerken fiyat da bu kadar artar' }, { key: 'portfolioReturn', label: 'Portföyün yıllık getirisi, %', kind: 'rate', signed: true },
  { key: 'contribution', label: 'Aylık katkı, $', kind: 'number' }, { key: 'buffer', label: 'Elde kalması gereken, $', kind: 'number', hint: 'Peşinattan sonra portföyde' },
  { key: 'shock', label: 'Dayanılması istenen düşüş, %', kind: 'rate' }, { key: 'pressureLimit', label: 'Taksitin kiradan fazlası en çok, $', kind: 'number', hint: 'Aylık, ilk üç yılın ortalaması' },
  { key: 'burdenLimit', label: 'Taksit maaşın en çok yüzde kaçı?', kind: 'rate' },
]
/** Emeklilik planı varken getiri ve katkı oradan gelir. */
const SHARED: Key[] = ['portfolioReturn', 'contribution']
type Write = (v: number) => string
const CHECKS: Record<CheckId, (m: HouseMonth, p: HousePlan, usd: Write, signedUsd: Write, limit: Write) => [string, string]> = {
  down: (m, _p, usd) => ['Peşinat çıkıyor', `Portföy ${usd(m.portfolio)}, peşinat ${usd(m.down)}`],
  buffer: (m, p, usd, _s, limit) => ['Peşinattan sonra yeterli para kalıyor', `Kalan ${usd(m.afterDown)}, sınır ${limit(p.buffer)}`],
  shock: (m, p, usd, _s, limit) => [`Piyasa %${plain(p.shock * 100, 0)} düşse de kalıyor`, `Düşüşten sonra ${usd(m.afterShock)}, sınır ${limit(p.buffer)}`],
  pressure: (m, p, _u, signedUsd, limit) => ['Taksit kirayı fazla aşmıyor', `Aylık fark ${signedUsd(m.pressure)}, sınır ${limit(p.pressureLimit)}`],
  burden: (m, p) => ['Taksit maaşa göre uygun', m.burden === null ? 'Son ayların maaşı yazılmamış' : `Maaşın %${plain(m.burden * 100, 0)} kadarı, sınır %${plain(p.burdenLimit * 100, 0)}`],
}

const STRATEGIES: Array<[StrategyId | 'own', string, string]> = [
  ['today', 'Bugün', 'Bugünkü portföyle'], ['first', 'İlk uygun ay', 'Dört koşulun ilk kez birlikte sağlandığı ay'],
  ['best', 'En dengeli ay', 'Kalan para, düşüşe dayanma, taksit yükü ve emekliliğe yakınlık birlikte puanlanır'],
  ['safe', 'Rahat alım', 'Son dönemde, sınırın 1,5 katı para kalarak'], ['own', 'Kendim seçeyim', 'Ay senden'],
]

const BEST = [['wealth', 'Sonda en çok varlık', 'Yalnız sondaki toplama bakar'], ['largest', 'Sınırların içindeki en yüksek kredi', 'Elde kalan para ve taksit yazdığın sınırları aşmıyor'], ['balanced', 'Dengeli seçim', 'Varlık, elde kalan para, taksit yükü ve düşüşe dayanma birlikte']] as const

export default function HouseScreen() {
  const { results, plans, usdTry, unit, closeRate } = useData(), [editing, setEditing] = useState(false)
  const life = useLife(), { result: sim } = useLifeSimulation(life), alone = useHouse(), plan = alone.plan, last = results.at(-1), retire = alone.retire
  const header = <AnalysisHeader title="Ev" subtitle={'Ne zaman alınabilir, emekliliğe etkisi ne?' + (unit === 'TRY' && closeRate ? ` 1 dolar ${plain(closeRate, 2)} ₺` : '')}>{last && <button className={'btn btn-sm ' + (plan ? 'btn-secondary' : 'btn-primary')} onClick={() => setEditing(true)}>{plan ? 'Planı değiştir' : 'Planı yaz'}</button>}</AnalysisHeader>
  const shared = life ? { portfolioReturn: (1 + life.base.r.paces[1].work) * (1 + life.inflation) - 1, contribution: life.base.r.contribution } : {}
  const dialog = editing && <PlanDialog title="Ev planı" specs={retire ? SPECS.filter(s => !SHARED.includes(s.key)) : SPECS} initial={plan ?? { shock: 0.25, burdenLimit: 0.4 }} onClose={() => setEditing(false)}
    note={retire ? 'Tutarlar bugünkü parayla. Getiri ve katkı emeklilik planından ve katkı evrelerinden gelir.' : undefined}
    onSave={v => savePlan({ id: 'house', ...v, ...retire ? plan ? { portfolioReturn: plan.portfolioReturn, contribution: plan.contribution } : shared as Pick<HousePlan, 'portfolioReturn' | 'contribution'> : {}, updatedAt: Date.now() })} />
  if (!last || !usdTry) return <>{header}<Card><Empty title="Bir ay kapanışı ve dolar kuru gerekiyor">Portföyünün bugünkü değeri oradan alınır.</Empty></Card>{dialog}</>
  if (!plan || !alone.start || !alone.result) return <>{header}<Card><Empty title="Ev planı yazılmamış">Evin fiyatını, peşinatı ve krediyi yaz; hangi ay alabileceğin burada çıksın. <FromFile /></Empty></Card>{dialog}</>
  return <>{header}
    {life ? <LifePlan life={life} sim={sim} page="ev" onEdit={() => setEditing(true)} /> : <Card><Empty title="Önce emeklilik planını yaz">Evin emekliliğe etkisi o zaman burada çıkar; şimdilik ev planındaki getiri ve katkıyla hesaplanıyor. <Link className="link" to="/analiz/emeklilik"><u>Emeklilik</u></Link></Empty></Card>}
    <Details plan={plan} start={life?.start ?? alone.start} result={life?.result ?? alone.result} life={life} inflation={inflationOf(plans)} />
    <HomePricesCard />
    <PhasesCard />
    {dialog}</>
}

function Details({ plan, start, result, life, inflation }: { plan: HousePlan; start: HouseStart; result: HouseResult; life: Life | null; inflation: number }) {
  const { unit } = useData(), { own, volatility } = useVolatility(), { when, month: ownMonth, nominal } = useLifeChoice()
  const { money, signedMoney, number } = useLifeMoney({ nominal, inflation }), [rentShift, setRentShift] = useState(0)
  // Ev hesabı `i`. ayın dolarıyla yürür; ortak yazım bugünün dolarını bekler.
  const at = (v: number, i: number) => v / (1 + inflation) ** (i / 12), show = (v: number, i: number) => money(at(v, i), i), signed = (v: number, i: number) => signedMoney(at(v, i), i), value = (v: number, i: number) => number(at(v, i), i)
  const final = result.months.at(-1)!, goal = plan.downPayment + plan.buffer
  const ready = useMemo(() => { const months = Math.min(240, result.months.length - 1)
    return simulate({ start: start.portfolio, months, retireAt: months, contribution: i => (start.contributionAt?.(shiftMonth(start.month, i)) ?? plan.contribution) / (1 + inflation) ** (i / 12), spend: 0, pension: () => 0, reserve: 0,
      annual: (1 + (start.annual ?? plan.portfolioReturn)) / (1 + inflation) - 1, volatility, paths: Math.min(own.paths, 3000), seed: own.seed, target: goal }) }, [plan, start, result, goal, inflation, volatility, own.paths, own.seed])
  const which = life?.which ?? 1, usdTry = start.usdTry, waiting = useMemo(() => life ? buyingYears(life.base, plan, usdTry, inflation, which) : [], [life, plan, usdTry, inflation, which])
  const options = { today: result.today, first: result.first, best: result.best, safe: result.safe, own: result.months[ownMonth ? Math.max(0, Math.min(final.index, monthsBetween(start.month, ownMonth))) : result.nearest.index]! }
  // Ev almama seçiliyken de alımın ayrıntısı ilk uygun ay için durur.
  const wanted = when === null || when === 'none' ? 'first' : when, choice = options[wanted] ? wanted : 'own', m = options[choice] ?? result.nearest, i = m.index, skipped = life?.picked === 'none'
  const end = result.outcome(i), flows = rentVersusLoan(plan, start, i)
  const inUnit = (usd: number, tl: number, k: number) => unit === 'TRY' ? tl : value(usd, k)
  // Aylık taksit ve kira üç ayda bir, farklar yıllık ortalamayla çizilir.
  const quarters = flows.map((f, k) => ({ ...f, k: i + k })).filter((_, k) => k % 3 === 0), cheaper = flows.find(f => f.instalment > 0 && f.extra <= 0)
  const years = Array.from({ length: Math.ceil(flows.length / 12) }, (_, y) => { const list = flows.slice(y * 12, y * 12 + 12); return { month: list[0]!.month, k: i + y * 12, extra: list.reduce((s, f) => s + f.extra, 0) / list.length } })
  const window = result.months.slice(0, Math.max(61, Math.min(result.months.length, (result.nearest.index || 24) * 2 + 1))).filter(x => x.index % 3 === 0)
  const grid = rateFxGrid({ ...plan, rentGrowth: plan.rentGrowth + rentShift }, start, i), loanGrid = plan.loan > 0 ? rateLoanGrid(plan, start, i) : null, loans = loanOptions(plan, start, i)
  const limit = plan.pressureLimit * (1 + inflation) ** (i / 12), tone = (v: number) => (limit - v) / Math.max(1, Math.abs(limit)), same = (a: number, b: number) => Math.abs(a - b) < 1e-9
  const side = life?.side, stops = life && side ? [['Alım ayı', i], ['Emeklilik', life.base.r.months], [`${life.base.plan.endAge} yaş`, life.path.length - 1]] as const : []
  const later = waiting.filter(w => w.ratio !== null), top = later.reduce<typeof later[number] | null>((a, b) => !a || b.ratio! > a.ratio! + 1e-9 ? b : a, null), without = life?.base.r.cases[which]!.ratio ?? null
  const chosenLoan = loans.find(l => l.best.includes('balanced')), when2 = readyMonth(ready)
  return <>
    <Card title="Ne zaman alayım?">
      <div className="grid grid-tiles" role="group" aria-label="Alım zamanı">{STRATEGIES.map(([id, name, hint]) => { const o = options[id]
        return <button key={id} type="button" className="card card-flat option" aria-pressed={!skipped && choice === id} disabled={!o} onClick={() => useLifeChoice.setState({ when: id })}>
          <span className="stat-label">{name}</span><strong>{o ? o.index === 0 && id !== 'own' ? 'Bugün' : monthName(o.month) : 'Koşullar tutmuyor'}</strong>
          <span className="field-hint">{o ? `Sonra kalan ${show(o.afterDown, o.index)}` : hint}</span>
          {o && <span className={'badge ' + (o.fits ? 'badge-success' : 'badge-warning')}>{o.fits ? 'Koşullar tamam' : `${o.checks.filter(c => c.ok === false).length} koşul tutmuyor`}</span>}
        </button> })}</div>
      <p className="field-hint">{skipped ? 'Yukarıda “Ev almazsam” seçili. ' : ''}{STRATEGIES.find(s => s[0] === choice)![2]}. Aşağıdaki her şey {monthName(m.month)} için hesaplanır.</p>
      {choice === 'own' && <Field label="Alım ayı">{id => <input id={id} className="input" type="month" min={start.month} max={final.month} placeholder={m.month} value={ownMonth || m.month} onChange={e => { if (/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) useLifeChoice.setState({ when: 'own', month: e.target.value }) }} />}</Field>}
    </Card>
    <div className="grid grid-wide">
      <Card title={`Koşullar, ${monthName(m.month)}`}>{m.checks.map(c => { const [label, hint] = CHECKS[c.id](m, plan, v => show(v, i), v => signed(v, i), v => money(v, i))
        return <div className="check" key={c.id}><span className={'badge ' + (c.ok === null ? '' : c.ok ? 'badge-success' : 'badge-warning')}>{c.ok === null ? 'Bilinmiyor' : c.ok ? 'Tamam' : 'Olmuyor'}</span><span><strong>{label}</strong><span className="subtle" style={{ display: 'block' }}>{hint}</span></span></div> })}</Card>
      <Card title="Alırsan ve almazsan">{life && side ? <><div className="table-wrap" tabIndex={0} role="group" aria-label="Ev alınan ve alınmayan yolun karşılaştırması"><table className="table"><thead><tr><th /><th className="n">Almazsan</th><th className="n">Alırsan</th><th className="n">Ev, borçsuz</th></tr></thead>
        <tbody>{stops.map(([name, k]) => { const x = life.path[k]!; return <tr key={name}><td><strong>{name}</strong><small>{monthName(x.month)}</small></td><td className="n">{money(x.without, k)}</td><td className="n">{x.liquid > 0 ? money(x.liquid, k) : 'Bitti'}</td><td className="n">{money(x.home - x.debt, k)}</td></tr> })}</tbody></table></div>
        <p className="field-hint">{lowestText(life, i, money)} “Alırsan” yalnız portföydür; ev satılmadıkça harcanabilir para değildir.</p></>
        : <div className="table-wrap"><table className="table"><tbody><tr><td>Ev almazsan portföy</td><td className="n">{show(end.without, final.index)}</td></tr><tr><td>Alırsan portföy</td><td className="n">{show(end.withHouse, final.index)}</td></tr><tr><td>Evin borçsuz değeri</td><td className="n">{show(end.equity, final.index)}</td></tr></tbody></table><p className="field-hint">{monthName(end.month)} ayında.</p></div>}</Card>
    </div>
    {life && later.length > 1 && <Card title="Beklersem emeklilik ne olur?"><TimeChart kind="line" label="Alım ayına göre emeklilikte gerekenin karşılanan kısmı" name="Ev alırsan" format={v => '%' + plain(v, 0)} height={240}
      points={later.map(w => ({ label: w.month.slice(0, 4), value: w.ratio! * 100, tip: <><strong>Gerekenin %{plain(w.ratio! * 100, 0)} kadarı</strong>{monthName(w.month)} ayında alırsan<br />{w.lasts ? `Para ${life.base.plan.endAge} yaşına yeter` : 'Para planın sonundan önce biter'}</> }))}
      others={[...without === null ? [] : [{ name: 'Ev almazsan', values: later.map(() => without * 100) }], { name: 'Gereken', values: later.map(() => 100) }]} marks={side && i > 0 ? [{ index: later.findIndex(w => w.index >= i), label: 'Seçilen ay' }].filter(x => x.index > 0) : []} />
      <p className="field-hint">Yatayda alım ayı. {top && `Emeklilik en çok ${top.index ? monthName(top.month) + ' alımında' : 'bugünkü alımda'} rahat eder: gerekenin %${plain(top.ratio! * 100, 0)} kadarı.`} Beklerken evin fiyatı da artar.</p></Card>}
    {plan.loan > 0 && <Card title="Taksit ve kira"><div className="grid grid-3">
      <Stat label="İlk taksit" hint="Kur arttıkça dolar karşılığı düşer">{show(m.payment, i)}</Stat>
      <Stat label="Üç yıl sonra taksit" hint="Bugünkü kur varsayımıyla">{show(m.paymentLater, i + 35)}</Stat>
      <Stat label="Taksit − kira" hint="Aylık, ilk üç yılın ortalaması">{signed(m.pressure, i)}</Stat></div>
      <TimeChart kind="line" label="Aylık taksit ve kira" name="Taksit" format={compact} height={220}
        points={quarters.map(f => { const v = inUnit(f.instalment, f.instalmentTl, f.k), r = inUnit(f.rent, f.rentTl, f.k); return { label: f.month.slice(0, 4), value: v, tip: <><strong>Taksit {amount(v, unit)}</strong>Kira {amount(r, unit)}<br />{monthName(f.month)}</> } })}
        others={[{ name: 'Kira', values: quarters.map(f => inUnit(f.rent, f.rentTl, f.k)) }]} />
      <p className="field-hint">{unit === 'TRY' ? 'O ayın lirasıyla. ' : ''}{cheaper ? `${monthName(cheaper.month)} ayından sonra taksit kiranın altında.` : 'Kredi boyunca taksit kiranın üstünde kalıyor.'}</p></Card>}
    {plan.loan > 0 && <FoldCard title="Ne kadar kredi çekmeli?" hint={chosenLoan ? `Dengeli seçim ${money(chosenLoan.loan)}, planın ${money(plan.loan)}` : 'Yazdığın sınırların içinde kalan kredi yok'}>
      <StackChart label="Kredi tutarına göre sondaki varlık" names={['Portföy', 'Evin borçsuz değeri']} format={compact} line={{ name: 'Yolda en düşük portföy', values: loans.map(l => value(l.end.lowest, monthsBetween(start.month, l.end.lowestMonth))) }}
        columns={loans.map(l => { const k = final.index; return { label: compact(number(l.loan)), parts: [value(l.end.withHouse, k), value(l.end.equity, k)], tip: <><strong>Sonda {show(l.end.withHouse + l.end.equity, k)}</strong>Portföy {show(l.end.withHouse, k)}<br />Ev {show(l.end.equity, k)}<br />En düşük portföy {show(l.end.lowest, monthsBetween(start.month, l.end.lowestMonth))}<br />Kredi {money(l.loan)}</> } })} />
      <div className="grid grid-3 section-gap">{BEST.map(([id, name, hint]) => { const l = loans.find(x => x.best.includes(id)); return <Stat key={id} label={name} hint={l ? hint : 'Yazdığın sınırların içinde kalan kredi yok'}>{l ? money(l.loan) : '–'}</Stat> })}</div>
      <div className="table-wrap" tabIndex={0} role="group" aria-label="Kredi seçenekleri"><table className="table"><thead><tr><th>Kredi</th><th className="n">İlk taksit</th><th className="n">En düşük portföy</th><th className="n">Sonda toplam</th><th className="n">Risk</th><th className="n wide">Peşinat</th></tr></thead>
        <tbody>{loans.map(l => <tr key={l.loan}><td><span className="amount">{money(l.loan)}</span>{l.planned && <small>Planın</small>}{l.best.map(b => <small key={b}>{BEST.find(x => x[0] === b)![1]}</small>)}{!l.affordable && <small>Peşinat yetmiyor</small>}</td><td className="n">{show(l.payment, i)}</td><td className="n"><Money value={value(l.end.lowest, monthsBetween(start.month, l.end.lowestMonth))} /></td><td className="n"><Money value={value(l.end.withHouse + l.end.equity, final.index)} /></td><td className="n"><span className={'badge ' + (l.risk < 30 ? 'badge-success' : l.risk < 60 ? 'badge-warning' : 'badge-danger')}>{plain(l.risk, 0)}</span></td><td className="n wide">{money(l.downPayment)}</td></tr>)}</tbody></table></div>
      <p className="field-hint">Sonda, {monthName(final.month)} demektir. Ev aynı ev: kredi azaldıkça peşinat o kadar artar; ikisi de bugünkü fiyatla yazılır. Risk 0 ile 100 arasıdır: en düşük portföy, taksitin maaşa oranı, düşüşten sonra kalan ve sondaki portföy birlikte puanlanır.</p></FoldCard>}
    <FoldCard title="Para o güne hazır olur mu?" hint={when2 === null ? `Dalgalanırsa ${money(goal)} için hiçbir yılda %90 olasılık yok` : when2 === 0 ? `${money(goal)} bugün hazır` : `Dalgalanırsa bile %90 olasılıkla ${lifeYear(start, when2)} yılında`}>
      <div className="grid grid-wide"><section><h3 className="section-title">Hazır olma olasılığı</h3><TimeChart kind="line" label="Peşinat ve kalması gereken paranın hazır olma olasılığı" format={v => '%' + plain(v, 0)} range={[0, 100]} height={220}
        points={ready.at.map((k, n) => ({ label: shiftMonth(start.month, k).slice(0, 4), value: ready.reached[n]! * 100, tip: <><strong>%{plain(ready.reached[n]! * 100, 0)}</strong>{monthName(shiftMonth(start.month, k))}</> }))} />
        <p className="field-hint">Portföyün, peşinat ve elde kalması gereken paranın toplamı {money(goal)} tutarına ulaşma olasılığı; oynaklık %{plain(volatility * 100, 1)}.</p></section>
      <section><h3 className="section-title">Peşinattan sonra kalan</h3><TimeChart kind="line" label="Alım ayına göre peşinattan sonra kalan para" name="Kalan" format={compact} height={220}
        points={window.map(x => ({ label: x.month.slice(0, 4), value: value(x.afterDown, x.index), tip: <><strong>Kalan {show(x.afterDown, x.index)}</strong>%{plain(plan.shock * 100, 0)} düşerse {show(x.afterShock, x.index)}<br />{monthName(x.month)}</> }))}
        others={[{ name: `Piyasa %${plain(plan.shock * 100, 0)} düşerse`, values: window.map(x => value(x.afterShock, x.index)) }, { name: 'Kalması gereken', values: window.map(x => number(plan.buffer, x.index)) }]} />
        <p className="field-hint">Yatayda alım ayı. Çizgiler kalması gerekenin üstüne çıkınca koşul tamamdır.</p></section></div></FoldCard>
    {life && side && <FoldCard title="Evin değeri ve borcu" hint={`Emeklilikte değeri ${money(side.at(life.base.r.months).home, life.base.r.months)}, kalan borç ${money(side.at(life.base.r.months).debt, life.base.r.months)}`}><TimeChart kind="line" label="Evin değeri ve kalan borç" name="Evin değeri" format={compact} height={220}
      points={life.path.flatMap((x, k) => k >= i && (k - i) % 12 === 0 ? [{ label: x.month.slice(0, 4), value: number(x.home, k), tip: <><strong>Ev {money(x.home, k)}</strong>Borç {money(x.debt, k)}<br />Borçsuz kısmı {money(x.home - x.debt, k)}<br />{monthName(lifeMonth(life, k))}</> }] : [])}
      others={[{ name: 'Kalan borç', values: life.path.flatMap((x, k) => k >= i && (k - i) % 12 === 0 ? [number(x.debt, k)] : []) }]} /></FoldCard>}
    {plan.loan > 0 && <FoldCard title="Faiz, kur, kira ve kredi değişirse taksit yükü" hint={`Şimdi taksit kiradan ayda ${signed(m.pressure, i)}; sınırın ${money(plan.pressureLimit, i)}`}>
      <div className="controls spaced"><div className="segmented" role="group" aria-label="Yıllık kira artışı">{[-0.1, 0, 0.1].map(d => <button key={d} type="button" aria-pressed={rentShift === d} onClick={() => setRentShift(d)}>Kira yılda %{plain((plan.rentGrowth + d) * 100, 0)}</button>)}</div></div>
      <Matrix label="Aylık faiz ve doların artışına göre taksitin kiradan fazlası" corner="Aylık faiz / dolar artışı" columns={grid.growths.map(g => ({ text: '%' + plain(g * 100, 0), current: same(g, plan.fxGrowth) }))}
        rows={grid.rates.map((rate, k) => ({ text: '%' + plain(rate * 100, 2), current: same(rate, plan.loanRate), cells: grid.values[k]!.map(v => ({ text: compact(value(v, i)), tone: tone(v) })) }))} />
      <p className="field-hint">Taksitin kiradan aylık fazlası, ilk üç yılın ortalaması. Yeşil, sınırının altıdır. Dolar yavaş artarsa sabit TL taksit dolar olarak ağır kalır.</p>
      {loanGrid && <><h3 className="section-title section-gap">Kredi tutarına göre</h3><Matrix label="Aylık faiz ve kredi tutarına göre taksitin kiradan fazlası" corner="Aylık faiz / kredi" columns={loanGrid.loans.map(l => ({ text: compact(number(l)), current: same(l, plan.loan) }))}
        rows={loanGrid.rates.map((rate, k) => ({ text: '%' + plain(rate * 100, 2), current: same(rate, plan.loanRate), cells: loanGrid.values[k]!.map(v => ({ text: compact(value(v, i)), tone: tone(v) })) }))} /></>}
      <h3 className="section-title section-gap">Yıllara göre fark</h3><TimeChart kind="bars" neutral label="Taksitin kiradan farkı, yıllara göre aylık ortalama" format={compact} height={200}
        points={years.map(y => ({ label: y.month.slice(0, 4), value: value(y.extra, y.k), tip: <><strong>Ayda {signed(y.extra, y.k)}</strong>{monthName(y.month)} ile başlayan yıl</> }))} /></FoldCard>}
  </>
}
const readyMonth = (s: Simulation) => s.at.find((_, k) => s.reached[k]! >= 0.9) ?? null
const lifeYear = (start: HouseStart, i: number) => shiftMonth(start.month, i).slice(0, 4)
function lowestText(life: Life, bought: number, money: (v: number, i: number) => string) {
  const gone = life.path.findIndex((x, k) => k >= bought && x.liquid <= 0)
  if (gone >= 0) return `Portföy ${monthName(lifeMonth(life, gone))} ayında biter.`
  let low = bought
  life.path.forEach((x, k) => { if (k > bought && x.liquid < life.path[low]!.liquid) low = k })
  return `Portföyün en az olduğu ay ${monthName(lifeMonth(life, low))}: ${money(life.path[low]!.liquid, low)}.`
}
