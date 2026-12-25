import { useMemo, useState } from 'react'
import { amount, monthName, useData, useShow } from '../app/data'
import { Matrix, TimeChart } from '../components/charts'
import { StackChart } from '../components/diagrams'
import { AnalysisHeader, FromFile, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Empty, Field, Money, Stat } from '../components/ui'
import { savePlan } from '../db/repo'
import { monthsBetween } from '../engine/finance'
import { housePath, loanOptions, rateFxGrid, rateLoanGrid, rentVersusLoan, type CheckId, type HouseMonth, type StrategyId } from '../engine/house'
import { simulate } from '../engine/monteCarlo'
import { shiftMonth } from '../engine/months'
import { compact, plain } from '../engine/numbers'
import type { HousePlan } from '../engine/plans'
import { HomePricesCard } from './ForecastCards'
import { PhasesCard } from './PhasesCard'
import { useHouse } from './useHouse'
import { useVolatility } from './useVolatility'

const SPECS: ReadonlyArray<Spec<Exclude<keyof HousePlan, 'id' | 'updatedAt'>>> = [
  { key: 'homeValue', label: 'Evin değeri, $', kind: 'number' }, { key: 'downPayment', label: 'Peşinat ve masraflar, $', kind: 'number' },
  { key: 'loan', label: 'Kredi, $', kind: 'number' }, { key: 'loanMonths', label: 'Kredi vadesi, ay', kind: 'number' },
  { key: 'loanRate', label: 'Aylık kredi faizi, %', kind: 'rate' }, { key: 'rentTl', label: 'Bugünkü aylık kira, ₺', kind: 'number' },
  { key: 'rentGrowth', label: 'Yıllık kira artışı, %', kind: 'rate', signed: true }, { key: 'fxGrowth', label: 'Doların yıllık artışı, %', kind: 'rate', signed: true },
  { key: 'homeGrowth', label: 'Evin yıllık değer artışı, %', kind: 'rate', signed: true, hint: 'Dolar olarak' }, { key: 'portfolioReturn', label: 'Portföyün yıllık getirisi, %', kind: 'rate', signed: true },
  { key: 'contribution', label: 'Aylık katkı, $', kind: 'number' }, { key: 'buffer', label: 'Elde kalması gereken, $', kind: 'number', hint: 'Peşinattan sonra portföyde' },
  { key: 'shock', label: 'Dayanılması istenen düşüş, %', kind: 'rate' }, { key: 'pressureLimit', label: 'Taksitin kiradan fazlası en çok, $', kind: 'number', hint: 'Aylık, ilk üç yılın ortalaması' },
  { key: 'burdenLimit', label: 'Taksit maaşın en çok yüzde kaçı?', kind: 'rate' },
]
type Write = (v: number) => string
const CHECKS: Record<CheckId, (m: HouseMonth, p: HousePlan, usd: Write, signedUsd: Write) => [string, string]> = {
  down: (m, p, usd) => ['Peşinat çıkıyor', `Portföy ${usd(m.portfolio)}, peşinat ${usd(p.downPayment)}`],
  buffer: (m, p, usd) => ['Peşinattan sonra yeterli para kalıyor', `Kalan ${usd(m.afterDown)}, sınır ${usd(p.buffer)}`],
  shock: (m, p, usd) => [`Piyasa %${plain(p.shock * 100, 0)} düşse de kalıyor`, `Düşüşten sonra ${usd(m.afterShock)}, sınır ${usd(p.buffer)}`],
  pressure: (m, p, usd, signedUsd) => ['Taksit kirayı fazla aşmıyor', `Aylık fark ${signedUsd(m.pressure)}, sınır ${usd(p.pressureLimit)}`],
  burden: (m, p) => ['Taksit maaşa göre uygun', m.burden === null ? 'Son ayların maaşı yazılmamış' : `Maaşın %${plain(m.burden * 100, 0)} kadarı, sınır %${plain(p.burdenLimit * 100, 0)}`],
}

const STRATEGIES: Array<[StrategyId | 'own', string, string]> = [
  ['today', 'Bugün', 'Bugünkü portföyle'], ['first', 'İlk uygun ay', 'Dört koşulun ilk kez birlikte sağlandığı ay'],
  ['best', 'En dengeli ay', 'Sonda kalan toplam varlık, peşinattan sonra kalan para, düşüşe dayanıklılık ve taksit yükü birlikte puanlanır'],
  ['safe', 'Rahat alım', 'Yolun ikinci yarısında, sınırın 1,5 katı para kalarak'], ['own', 'Kendim seçeyim', 'Ay senden'],
]

const BEST = [['wealth', 'Sonda en çok varlık', 'Yalnız sondaki toplama bakar'], ['largest', 'Sınırların içindeki en yüksek kredi', 'Elde kalan para ve taksit yazdığın sınırları aşmıyor'], ['balanced', 'Dengeli seçim', 'Varlık, elde kalan para, taksit yükü ve düşüşe dayanma birlikte']] as const

export default function HouseScreen() {
  const { results, usdTry, unit, closeRate } = useData()
  const { show, signed, convert } = useShow()
  const [rentShift, setRentShift] = useState(0), [editing, setEditing] = useState(false), [picked, setPicked] = useState<StrategyId | 'own'>('first'), [ownMonth, setOwnMonth] = useState('')
  const { own, volatility } = useVolatility()
  const { plan, retire, start, result } = useHouse(), last = results.at(-1)
  const ready = useMemo(() => plan && start && simulate({
    start: start.portfolio, months: Math.min(240, result!.months.length - 1), retireAt: Math.min(240, result!.months.length - 1), contribution: i => start.contributionAt?.(shiftMonth(start.month, i)) ?? plan.contribution,
    spend: 0, pension: () => 0, reserve: 0, annual: plan.portfolioReturn, volatility, paths: Math.min(own.paths, 3000), seed: own.seed, target: plan.downPayment + plan.buffer,
  }), [plan, start, result, volatility, own.paths, own.seed])
  const header = <AnalysisHeader title="Ev" subtitle={unit === 'TRY' && closeRate ? `Ne zaman alınabilir, emekliliğe etkisi ne; 1 dolar ${plain(closeRate, 2)} ₺` : 'Ne zaman alınabilir, emekliliğe etkisi ne'}>{last && <button className={'btn btn-sm ' + (plan ? 'btn-secondary' : 'btn-primary')} onClick={() => setEditing(true)}>{plan ? 'Planı değiştir' : 'Planı yaz'}</button>}</AnalysisHeader>
  const dialog = editing && <PlanDialog title="Ev planı" specs={SPECS} initial={plan ?? { shock: 0.25, burdenLimit: 0.4 }} onClose={() => setEditing(false)}
    onSave={v => savePlan({ id: 'house', ...v, updatedAt: Date.now() })} />
  if (!last || !usdTry) return <>{header}<Card><Empty title="Bir ay kapanışı ve dolar kuru gerekiyor">Portföyünün bugünkü değeri oradan alınır.</Empty></Card>{dialog}</>
  if (!plan || !start || !result || !ready) return <>{header}<Card><Empty title="Ev planı yazılmamış">Evin fiyatını, peşinatı ve krediyi yaz; hangi ay alabileceğin burada çıksın. <FromFile /></Empty></Card>{dialog}</>

  const final = result.months.at(-1)!, ownIndex = ownMonth ? Math.max(0, Math.min(final.index, monthsBetween(last.month, ownMonth))) : result.nearest.index
  const options = { today: result.today, first: result.first, best: result.best, safe: result.safe, own: result.months[ownIndex]! }
  const choice = options[picked] ? picked : 'own', m = options[choice] ?? result.nearest
  const end = result.outcome(m.index), flows = rentVersusLoan(plan, start, m.index), path = housePath(plan, start, m.index)
  const inUnit = (usd: number, tl: number) => unit === 'TRY' ? tl : usd
  const text = (v: number) => amount(v, unit)
  // Aylık taksit ve kira üç ayda bir, farklar yıllık ortalamayla çizilir.
  const quarters = flows.filter((_, i) => i % 3 === 0), cheaper = flows.find(f => f.instalment > 0 && f.extra <= 0)
  const years = Array.from({ length: Math.ceil(flows.length / 12) }, (_, y) => { const list = flows.slice(y * 12, y * 12 + 12); return { month: list[0]!.month, extra: list.reduce((s, f) => s + f.extra, 0) / list.length, total: list.at(-1)!.total } })
  const window = result.months.slice(0, Math.max(61, Math.min(result.months.length, (result.nearest.index || 24) * 2 + 1))).filter(x => x.index % 3 === 0)
  const grid = rateFxGrid({ ...plan, rentGrowth: plan.rentGrowth + rentShift }, start, m.index), loanGrid = plan.loan > 0 ? rateLoanGrid(plan, start, m.index) : null, loans = loanOptions(plan, start, m.index)
  const tone = (v: number) => (plan.pressureLimit - v) / Math.max(1, Math.abs(plan.pressureLimit))
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-9
  return <>
    {header}
    <Card title="En erken ne zaman?">
      <div className="stat">{!result.first ? 'Bu koşullarla olmuyor' : result.first.index === 0 ? 'Bugün alınabilir' : monthName(result.first.month)}</div>
      <p className="muted">{result.first ? result.first.index === 0 ? 'Dört koşul da bugünkü portföyle sağlanıyor.' : `${result.first.index} ay sonra, portföy ${show(result.first.portfolio)} olunca dört koşul birlikte sağlanıyor.` : `En yakın ay ${monthName(result.nearest.month)}. Hangi koşulun tutmadığı aşağıda.`}</p>
    </Card>
    <Card title="Ne zaman alayım?">
      <div className="grid grid-tiles" role="group" aria-label="Alım zamanı">{STRATEGIES.map(([id, name, hint]) => { const o = options[id]
        return <button key={id} type="button" className="card card-flat option" aria-pressed={choice === id} disabled={!o} onClick={() => setPicked(id)}>
          <span className="stat-label">{name}</span><strong>{o ? o.index === 0 && id !== 'own' ? 'Bugün' : monthName(o.month) : 'Koşullar tutmuyor'}</strong>
          <span className="field-hint">{o ? `Sonra kalan ${show(o.afterDown)}` : hint}</span>
          {o && <span className={'badge ' + (o.fits ? 'badge-success' : 'badge-warning')}>{o.fits ? 'Koşullar tamam' : `${o.checks.filter(c => c.ok === false).length} koşul tutmuyor`}</span>}
        </button> })}</div>
      <p className="field-hint">{STRATEGIES.find(s => s[0] === choice)![2]}. Aşağıdaki her şey {monthName(m.month)} için hesaplanır.</p>
      {choice === 'own' && <Field label="Alım ayı">{id => <input id={id} className="input" type="month" min={last.month} max={final.month} placeholder={m.month} value={ownMonth || m.month} onChange={e => setOwnMonth(/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value) ? e.target.value : ownMonth)} />}</Field>}
    </Card>
    <div className="grid grid-wide">
      <Card title={`Koşullar, ${monthName(m.month)}`}>{m.checks.map(c => { const [label, hint] = CHECKS[c.id](m, plan, v => show(v), v => signed(v))
        return <div className="check" key={c.id}><span className={'badge ' + (c.ok === null ? '' : c.ok ? 'badge-success' : 'badge-warning')}>{c.ok === null ? 'Bilinmiyor' : c.ok ? 'Tamam' : 'Olmuyor'}</span><span><strong>{label}</strong><span className="subtle" style={{ display: 'block' }}>{hint}</span></span></div> })}</Card>
      <Card title={retire ? `Emeklilikte, ${monthName(end.month)}` : `20 yıl sonra, ${monthName(end.month)}`}><div className="table-wrap"><table className="table">
        <thead><tr><th /><th className="n">Ev almazsan</th><th className="n">Ev alırsan</th></tr></thead><tbody>
          <tr><td><strong>Portföy</strong></td><td className="n"><Money value={convert(end.without)} /></td><td className="n"><Money value={convert(end.withHouse)} /></td></tr>
          <tr><td><strong>Evin borçsuz değeri</strong><small>Değeri {show(end.homeValue)}, kalan borç {show(end.debt)}</small></td><td className="n">–</td><td className="n"><Money value={convert(end.equity)} /></td></tr>
          <tr><td><strong>Toplam</strong><small>Ev almazsan kira sürer</small></td><td className="n"><Money value={convert(end.without)} /></td><td className="n"><Money value={convert(end.withHouse + end.equity)} /></td></tr>
        </tbody></table></div><p className="field-hint">Ev alınınca portföy en çok {monthName(end.lowestMonth)} ayında azalır: {show(end.lowest)}. Tutarlar o ayın parasıyladır, enflasyon düşülmez; hesap ev planına yazdığın yılda %{plain(plan.portfolioReturn * 100, 1)} getiri ve {start.contributionAt ? 'katkı evreleriyle' : `ayda ${show(plan.contribution)} katkıyla`} yapılır. Emeklilik sayfası bugünkü parayı ve kendi getiri varsayımını kullandığı için oradaki tutarlar farklıdır.</p></Card>
    </div>
    <div className="grid grid-3">
      <Stat label="İlk taksit" hint="Kur arttıkça dolar karşılığı düşer">{show(m.payment)}</Stat>
      <Stat label="Üç yıl sonra taksit" hint="Bugünkü kur varsayımıyla">{show(m.paymentLater)}</Stat>
      <Stat label="Taksit − kira" hint="Aylık, ilk üç yılın ortalaması">{signed(m.pressure)}</Stat>
    </div>
    {plan.loan > 0 && <div className="grid grid-wide">
      <Card title="Taksit ve kira"><TimeChart kind="line" label="Aylık taksit ve kira" name="Taksit" format={compact} height={220}
        points={quarters.map(f => { const v = inUnit(f.instalment, f.instalmentTl), r = inUnit(f.rent, f.rentTl); return { label: f.month.slice(0, 4), value: v, tip: <><strong>Taksit {text(v)}</strong>Kira {text(r)}<br />{monthName(f.month)}</> } })}
        others={[{ name: 'Kira', values: quarters.map(f => inUnit(f.rent, f.rentTl)) }]} />
        <p className="field-hint">Her ayın kendi kuruyla{unit === 'TRY' ? ', o ayın lirası' : ''}. {cheaper ? `${monthName(cheaper.month)} ayından sonra taksit kiranın altında.` : 'Kredi boyunca taksit kiranın üstünde kalıyor.'}</p></Card>
      <Card title="Taksit kiradan ne kadar fazla?"><TimeChart kind="line" label="Taksitin kiradan farkı, yıllara göre aylık ortalama" name="Aylık fark" format={compact} height={220}
        points={years.map(y => ({ label: y.month.slice(0, 4), value: convert(y.extra) ?? 0, tip: <><strong>Ayda {signed(y.extra)}</strong>Toplam {signed(y.total)}<br />{monthName(y.month)} ile başlayan yıl</> }))} />
        <p className="field-hint">Eksi tutar, taksitin kiradan ucuz olduğu yıldır. Kredi boyunca toplam fark {signed(years.at(-1)!.total)}.</p></Card>
    </div>}
    <Card title="Ev alırsam ve almazsam"><TimeChart kind="line" label="Ev alınca ve alınmayınca toplam varlık" name="Ev alırsam, ev dahil" format={compact} height={260}
      points={path.map(p => ({ label: p.month.slice(0, 4), value: convert(p.with + p.equity) ?? 0, tip: <><strong>Alırsam {show(p.with + p.equity)}</strong>Portföyde {show(p.with)}<br />Almazsam {show(p.without)}<br />{monthName(p.month)}</> }))}
      others={[{ name: 'Ev almazsam', values: path.map(p => convert(p.without)) }, { name: 'Ev alırsam, yalnız portföy', values: path.map(p => convert(p.with)) }]}
      marks={m.index > 0 ? [{ index: path.findIndex(p => p.month === m.month), label: 'Alım' }] : []} /></Card>
    <div className="grid grid-wide">
      <Card title="Peşinattan sonra ne kalır?"><TimeChart kind="line" label="Alım ayına göre peşinattan sonra kalan para" name="Kalan" format={compact} height={220}
        points={window.map(x => ({ label: x.month.slice(0, 4), value: convert(x.afterDown) ?? 0, tip: <><strong>Kalan {show(x.afterDown)}</strong>%{plain(plan.shock * 100, 0)} düşerse {show(x.afterShock)}<br />{monthName(x.month)}</> }))}
        others={[{ name: `Piyasa %${plain(plan.shock * 100, 0)} düşerse`, values: window.map(x => convert(x.afterShock)) }, { name: 'Kalması gereken', values: window.map(() => convert(plan.buffer)) }]} />
        <p className="field-hint">Yatayda alım ayı. Kalan para, kalması gereken çizginin üstüne çıkınca koşul tamamdır.</p></Card>
      <Card title="Para o güne hazır olur mu?"><TimeChart kind="line" label="Peşinat ve kalması gereken paranın hazır olma olasılığı" format={v => '%' + plain(v, 0)} range={[0, 100]} height={220}
        points={ready.at.map((i, k) => ({ label: shiftMonth(start.month, i).slice(0, 4), value: ready.reached[k]! * 100, tip: <><strong>%{plain(ready.reached[k]! * 100, 0)}</strong>{monthName(shiftMonth(start.month, i))}</> }))} />
        <p className="field-hint">Portföyün dalgalanırsa {show(plan.downPayment + plan.buffer)} tutarına ulaşma olasılığı; oynaklık %{plain(volatility * 100, 1)}.</p></Card>
    </div>
    {plan.loan > 0 && <Card title="Faiz, kur ve kira değişirse taksit yükü"><div className="controls spaced"><div className="segmented" role="group" aria-label="Yıllık kira artışı">{[-0.1, 0, 0.1].map(d => <button key={d} type="button" aria-pressed={rentShift === d} onClick={() => setRentShift(d)}>Kira yılda %{plain((plan.rentGrowth + d) * 100, 0)}</button>)}</div></div><Matrix label="Aylık faiz ve doların artışına göre taksitin kiradan fazlası" corner="Aylık faiz / dolar artışı"
      columns={grid.growths.map(g => ({ text: '%' + plain(g * 100, 0), current: same(g, plan.fxGrowth) }))}
      rows={grid.rates.map((rate, i) => ({ text: '%' + plain(rate * 100, 2), current: same(rate, plan.loanRate), cells: grid.values[i]!.map(v => ({ text: compact(convert(v) ?? 0), tone: tone(v) })) }))} />
      <p className="field-hint">Taksitin kiradan aylık fazlası, ilk üç yılın ortalaması. Yeşil, yazdığın {show(plan.pressureLimit)} sınırının altıdır. Dolar yavaş artarsa sabit TL taksit dolar olarak ağır kalır.</p></Card>}
    {plan.loan > 0 && <Card title="Ne kadar kredi çekmeli?">
      <StackChart label="Kredi tutarına göre sondaki varlık" names={['Portföy', 'Evin borçsuz değeri']} format={compact} line={{ name: 'Yolda en düşük portföy', values: loans.map(l => convert(l.end.lowest) ?? 0) }}
        columns={loans.map(l => ({ label: compact(convert(l.loan) ?? 0), parts: [convert(l.end.withHouse) ?? 0, convert(l.end.equity) ?? 0], tip: <><strong>Sonda {show(l.end.withHouse + l.end.equity)}</strong>Portföy {show(l.end.withHouse)}<br />Ev {show(l.end.equity)}<br />En düşük portföy {show(l.end.lowest)}<br />Kredi {show(l.loan)}</> }))} />
      <div className="grid grid-3 section-gap">{BEST.map(([id, name, hint]) => { const l = loans.find(x => x.best.includes(id)); return <Stat key={id} label={name} hint={l ? hint : 'Yazdığın sınırların içinde kalan kredi yok'}>{l ? show(l.loan) : '–'}</Stat> })}</div>
      <div className="table-wrap" tabIndex={0} role="group" aria-label="Kredi seçenekleri"><table className="table"><thead><tr><th>Kredi</th><th className="n">İlk taksit</th><th className="n">En düşük portföy</th><th className="n">Sonda toplam</th><th className="n">Risk</th><th className="n wide">Peşinat</th></tr></thead>
        <tbody>{loans.map(l => <tr key={l.loan}><td><span className="amount">{show(l.loan)}</span>{l.planned && <small>Planın</small>}{l.best.map(b => <small key={b}>{BEST.find(x => x[0] === b)![1]}</small>)}{!l.affordable && <small>Peşinat yetmiyor</small>}</td><td className="n">{show(l.payment)}</td><td className="n"><Money value={convert(l.end.lowest)} /></td><td className="n"><Money value={convert(l.end.withHouse + l.end.equity)} /></td><td className="n"><span className={'badge ' + (l.risk < 30 ? 'badge-success' : l.risk < 60 ? 'badge-warning' : 'badge-danger')}>{plain(l.risk, 0)}</span></td><td className="n wide">{show(l.downPayment)}</td></tr>)}</tbody></table></div>
      <p className="field-hint">Ev aynı ev: kredi azaldıkça peşinat o kadar artar. Risk 0 ile 100 arasıdır: yolda en düşük portföy, taksitin maaşa oranı, düşüşten sonra kalan ve sondaki portföy birlikte puanlanır.</p></Card>}
    {loanGrid && <Card title="Faiz ve kredi tutarına göre taksit yükü"><Matrix label="Aylık faiz ve kredi tutarına göre taksitin kiradan fazlası" corner="Aylık faiz / kredi"
      columns={loanGrid.loans.map(l => ({ text: compact(convert(l) ?? 0), current: same(l, plan.loan) }))}
      rows={loanGrid.rates.map((rate, i) => ({ text: '%' + plain(rate * 100, 2), current: same(rate, plan.loanRate), cells: loanGrid.values[i]!.map(v => ({ text: compact(convert(v) ?? 0), tone: tone(v) })) }))} />
      <p className="field-hint">Aylık fark, ilk üç yılın ortalaması.</p></Card>}
    <HomePricesCard />
    <PhasesCard />
    {dialog}
  </>
}
