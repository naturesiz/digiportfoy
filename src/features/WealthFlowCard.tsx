import { useMemo, useState } from 'react'
import { amount, monthName, useData } from '../app/data'
import { Sankey, type SankeyColumn, type SankeyLink, type SankeyNode } from '../components/Sankey'
import { useWidth } from '../components/scale'
import { Card } from '../components/ui'
import { usCpi } from '../engine/cpi'
import { trCpi, usdTryRates } from '../engine/market'
import { propertyIds } from '../engine/months'
import { plain, signedUsd } from '../engine/numbers'
import { cardFlow, classHoldings, classShares, DOLLAR, wealthFlow, type FlowKey } from '../engine/wealthFlow'
import { LONG, pct } from './budgetText'

type Stage = 'sources' | 'classes' | 'holdings' | 'cards'
const NAMES: Record<FlowKey, [string, string]> = {
  start: ['Başlangıç portföyü', 'Dönemin ilk günündeki portföy'], salary: ['Maaş', 'Dönemde gelen maaşın tamamı'], extra: ['Dışarıdan eklenen', 'Maaştan artanın üstünde portföye giren para'],
  gain: ['Yatırım kazancı', 'Kârla kapanan ayların toplamı'], loss: ['Yatırım kaybı', 'Zararla kapanan ayların toplamı'], fx: ['Kur etkisi', 'Bakiyeler ay sonu, akışlar ayın ortalama kuruyla çevrilince kalan fark'],
  gap: ['Açıklanamayan fark', 'Ay kapanışlarının birbirini tutmayan kısmı; kazanç sayılmaz'], expenses: ['Harcamalar', 'Ay kapanışlarına yazılan gider'], aside: ['Portföye girmeyen', 'Maaştan artıp portföye konmayan para'],
  inflation: ['Enflasyon kaybı', 'Duran paranın kaybettiği alım gücü'],
}
const TONES: Record<FlowKey, string> = { start: 'var(--c-cat-3)', salary: 'var(--c-cat-3)', extra: 'var(--c-cat-3)', gain: 'var(--c-cat-3)', fx: 'var(--c-text-3)', gap: 'var(--c-text-3)', expenses: 'var(--c-danger)', loss: 'var(--c-danger)', aside: 'var(--c-danger)', inflation: 'var(--c-danger)' }
const GOLD = 'var(--c-cat-4)', BLUE = 'var(--c-cat-1)', GRAY = 'var(--c-text-3)'
const HELP: Record<Stage, string> = {
  sources: 'Solda servetinin kaynakları, ortada hepsinin toplamı, sağda bugün duran portföy ve onu azaltanlar var. Maaş şeridinin koyu kısmı harcamadan artandır. Portföye dokununca varlıklara, harcamalara dokununca kart kategorilerine açılır.',
  classes: 'Portföyün hangi sınıfta durduğu. Bir sınıfa dokununca içindeki ürünler maliyet ve kârlarıyla açılır; portföye dokununca kaynaklara dönersin.',
  holdings: 'Sınıfın içindeki ürünler: bugünkü değer, maliyet ve satılmamış kâr ya da zarar. Soldaki sınıfa dokununca dağılıma dönersin.',
  cards: 'Kapanışlara yazdığın gider, kart ekstrelerinden bilinen net harcama ve kart dışında kalan olarak ayrılır. Net harcamaya iadeler eklenince kategorilere bölünen toplam çıkar.',
}

/** Portfoy.html'deki "Servet akışı ve portföy bilançosu": dört katlı, dokununca açılan para akışı. */
export function WealthFlowCard() {
  const { results, accounts, assets, transactions, expenses, unit, lira, usdTry } = useData(), [ref, width] = useWidth(), wide = width >= 660
  const [period, setPeriod] = useState('all'), [real, setReal] = useState(false), [stage, setStage] = useState<Stage>('sources'), [chosen, setChosen] = useState('')
  const rates = unit === 'TRY' && lira ? lira : DOLLAR, prices = real ? unit === 'TRY' ? trCpi : usCpi : null, property = useMemo(() => propertyIds(accounts), [accounts])
  const years = [...new Set(results.map(r => r.month.slice(0, 4)))], year = period.length >= 4 ? period.slice(0, 4) : '', newest = results.at(-1)
  const list = useMemo(() => period === 'all' ? results : period === '12' ? results.slice(-12) : results.filter(r => r.month.startsWith(period)), [results, period])
  const flow = useMemo(() => wealthFlow(list, rates, prices), [list, rates, prices])
  const text = (v: number) => amount(v, unit), share = (v: number, of: number) => of <= 0 ? '–' : v / of < 0.01 ? '%' + plain(v / of * 100, 1) : pct(v / of), signed = (v: number) => unit === 'TRY' ? signedUsd(v).replace('$', '₺') : signedUsd(v)
  const month = flow && list.find(r => r.month === flow.last), current = !!flow && !!newest && flow.last === newest.month
  // Sınıfın rengi dönemden döneme değişmesin diye son kapanıştaki sırayla verilir.
  const order = newest ? classShares(newest, accounts, property, 1).map(c => c.name) : [], paint = (name: string) => { const i = order.indexOf(name); return i >= 0 && i < 5 ? `var(--c-cat-${i + 1})` : GRAY }
  const cards = flow && cardFlow(expenses, list.map(r => r.month).filter(m => m >= flow.first && m <= flow.last), unit, usdTryRates, prices)
  const go = (next: Stage) => setStage(next), title = (key: FlowKey) => NAMES[key][0], tip = (name: string, value: string, more: string) => <><strong>{value}</strong>{name}<br />{more}</>
  const node = (id: string, label: string, value: number, color: string, side: SankeyNode['side'], lines: SankeyNode['lines'], more: string, action?: SankeyNode['action']): SankeyNode => ({ id, label, value, color, side, lines, tip: tip(label || 'Brüt servet', text(value), more), action })
  const active: Stage = stage === 'cards' && !cards || stage === 'holdings' && !current ? 'sources' : stage

  const charts: Array<{ columns: SankeyColumn[]; links: SankeyLink[] }> = []
  if (flow && month && active === 'sources') {
    const portfolio = node('portfolio', wide ? 'Portföy' : 'Bugünkü portföy', flow.close, GOLD, wide ? 'start' : 'end', [`${text(flow.close)} · ${share(flow.close, flow.gross)}`], `${monthName(flow.last)} sonunda`, { name: 'varlık dağılımını aç', run: () => go('classes') })
    const losses = flow.losses.map(i => node(i.key, title(i.key), i.value, TONES[i.key], 'end', [`${text(i.value)} · ${share(i.value, flow.gross)}`], NAMES[i.key][1], i.key === 'expenses' && cards ? { name: 'kart kategorilerini aç', run: () => go('cards') } : undefined))
    charts.push({
      columns: [
        { title: 'Servetin kaynakları', nodes: flow.sources.map(i => node(i.key, title(i.key), i.value, TONES[i.key], 'start', [`${text(i.value)} · ${share(i.value, flow.gross)}`, ...i.saved && i.saved > 0 ? [wide ? `Artan ${text(i.saved)} · ${share(i.saved, i.value)}` : `${share(i.saved, i.value)} kadarı arttı`] : []], i.saved ? `${NAMES[i.key][1]}. Artan ${text(i.saved)}` : NAMES[i.key][1])) },
        { title: 'Toplam', nodes: [node('gross', wide ? 'Brüt servet' : '', flow.gross, 'var(--c-text)', 'above', wide ? [text(flow.gross)] : [], 'Bütün kaynakların toplamı')] },
        ...wide ? [{ title: 'Bugün duran', nodes: [portfolio], level: 'gross' }, { title: 'Azaltan etkiler', nodes: losses, below: 'portfolio' }] : [{ title: 'Nereye gitti', nodes: [portfolio, ...losses] }],
      ],
      links: [...flow.sources.map(i => ({ from: i.key, to: 'gross', value: i.value, color: TONES[i.key], part: i.saved && i.saved > 0 ? i.saved : undefined, tip: tip(title(i.key), text(i.value), i.saved ? `Koyu kısım harcamadan artan: ${text(i.saved)}` : NAMES[i.key][1]) })),
        { from: 'gross', to: 'portfolio', value: flow.close, color: GOLD, tip: tip('Portföyde kalan', text(flow.close), monthName(flow.last)) },
        ...flow.losses.map(i => ({ from: 'gross', to: i.key, value: i.value, color: TONES[i.key], tip: tip(title(i.key), text(i.value), NAMES[i.key][1]) }))],
    })
  }
  if (flow && month && active === 'classes') {
    const shares = classShares(month, accounts, property, rates.end(flow.last) ?? 1), sum = shares.reduce((s, c) => s + c.value, 0)
    charts.push({
      columns: [{ title: 'Portföy', nodes: [node('portfolio', 'Portföy', sum, GOLD, 'above', [text(sum)], `${monthName(flow.last)} sonunda`, { name: 'kaynaklara dön', run: () => go('sources') })] },
        { title: 'Varlık dağılımı', nodes: shares.map(c => node('c:' + c.name, c.name, c.value, paint(c.name), 'end', [`${text(c.value)} · ${share(c.value, sum)}`], `Portföyün ${share(c.value, sum)} kadarı`, current ? { name: 'ürünlerini aç', run: () => { setChosen(c.name); go('holdings') } } : undefined)) }],
      links: shares.map(c => ({ from: 'portfolio', to: 'c:' + c.name, value: c.value, color: paint(c.name), tip: tip(c.name, text(c.value), share(c.value, sum)) })),
    })
  }
  const held = active === 'holdings' ? classHoldings(chosen, { accounts, assets, transactions }, unit, usdTry, prices) : [], worth = held.reduce((s, h) => s + h.value, 0)
  const closing = active === 'holdings' && month ? classShares(month, accounts, property, rates.end(month.month) ?? 1).find(c => c.name === chosen)?.value ?? 0 : 0
  const profit = (value: number, cost: number | null): SankeyNode['lines'] => cost === null || cost <= 0 ? [] : [{ text: `${signed(value - cost)} · ${value < cost ? '−' : '+'}${pct(Math.abs(value / cost - 1))}`, tone: value < cost ? 'down' : 'up' }]
  const costs = held.every(h => h.cost !== null) ? held.reduce((s, h) => s + h.cost!, 0) : null, realCosts = real && held.every(h => h.realCost !== null) ? held.reduce((s, h) => s + h.realCost!, 0) : null
  if (held.length) charts.push({
    columns: [{ title: 'Seçili sınıf', nodes: [node('class', chosen, worth, paint(chosen), 'above', [text(worth), ...costs === null ? [] : [`Maliyet ${text(costs)}`], ...profit(worth, costs), ...realCosts === null ? [] : [`Enflasyonla maliyet ${text(realCosts)}`, ...profit(worth, realCosts)]], 'Ürünlerin bugünkü değeri', { name: 'dağılıma dön', run: () => go('classes') })] },
      { title: 'Ürünler, maliyet ve kâr', nodes: held.map(h => node('h:' + h.asset.id, h.asset.ticker, h.value, paint(chosen), 'end', [`${text(h.value)} · ${share(h.value, worth)}`, ...h.cost === null ? ['Maliyeti bilinmiyor'] : [`Maliyet ${text(h.cost)}`], ...profit(h.value, h.cost), ...h.realCost === null ? [] : [`Enflasyonla ${text(h.realCost)}`, ...profit(h.value, h.realCost)]], h.asset.name)) }],
    links: held.map(h => ({ from: 'class', to: 'h:' + h.asset.id, value: h.value, color: paint(chosen), tip: tip(h.asset.name, text(h.value), h.cost === null ? 'Maliyeti bilinmiyor' : `Maliyet ${text(h.cost)}`) })),
  })
  if (flow && cards && active === 'cards') {
    const outside = flow.expenses - cards.net, fits = outside > -0.5, tint = (i: number) => i < 5 && cards.categories[i]!.name !== 'Diğer kategoriler' ? `var(--c-cat-${i + 1})` : GRAY
    const back = { name: 'kaynaklara dön', run: () => go('sources') }
    const all = node('all', 'Harcamalar', flow.expenses, 'var(--c-danger)', 'above', [text(flow.expenses)], NAMES.expenses[1], back)
    const net = node('net', 'Kartla, iade düşülmüş', cards.net, BLUE, wide ? 'start' : 'end', [`${text(cards.net)} · ${share(cards.net, flow.expenses)}`], 'Ekstrelerdeki harcama, iadeler düşülmüş')
    const other = node('other', 'Kart dışı', outside, GRAY, wide ? 'start' : 'end', [`${text(outside)} · ${share(outside, flow.expenses)}`], 'Nakit, havale ve ekstresi yüklenmemiş aylar')
    const refund = node('refund', 'İadeler', cards.refunds, 'var(--c-success)', 'start', [text(cards.refunds)], 'Geri alınan harcama')
    const gross = node('gross', 'Kart harcaması', cards.gross, BLUE, 'above', [text(cards.gross)], 'İadeler düşülmeden', fits && wide ? undefined : back)
    const groups = cards.categories.map((c, i) => node('k:' + c.name, c.name, c.value, tint(i), 'end', [`${text(c.value)} · ${share(c.value, cards.gross)}`], `Kart harcamasının ${share(c.value, cards.gross)} kadarı`))
    const left = [{ from: 'all', to: 'net', value: cards.net, color: BLUE, tip: net.tip }, { from: 'all', to: 'other', value: outside, color: GRAY, tip: other.tip }]
    const right = cards.categories.map((c, i) => ({ from: 'gross', to: 'k:' + c.name, value: c.value, color: tint(i), tip: groups[i]!.tip }))
    const kinds = { title: 'Kategoriler', nodes: groups }, second = [net, ...wide && cards.refunds >= 0.5 ? [refund] : [], ...outside >= 0.5 ? [other] : []]
    if (fits && wide) charts.push({ columns: [{ title: 'Harcamalar', nodes: [all] }, { title: 'Nasıl ödendi', nodes: second }, { title: 'Kart toplamı', nodes: [gross] }, kinds],
      links: [...left, { from: 'net', to: 'gross', value: cards.net, color: BLUE, tip: net.tip }, { from: 'refund', to: 'gross', value: cards.refunds, color: 'var(--c-success)', tip: refund.tip }, ...right] })
    else { if (fits) charts.push({ columns: [{ title: 'Harcamalar', nodes: [all] }, { title: 'Nasıl ödendi', nodes: second }], links: left }); charts.push({ columns: [{ title: 'Kart toplamı', nodes: [gross] }, kinds], links: right }) }
  }

  const stages: Array<[Stage, string]> = [['sources', 'Kaynaklar'], ['classes', 'Varlık dağılımı'], ...active === 'holdings' ? [['holdings', chosen] as [Stage, string]] : [], ...cards ? [['cards', 'Kart harcaması'] as [Stage, string]] : []]
  return <Card title="Para nereden geldi, nereye gitti?">
    <div className="controls spaced">
      <select className="select" style={{ width: 'auto' }} aria-label="Dönem" value={year || period} onChange={e => setPeriod(e.target.value)}><option value="all">Baştan beri</option>{results.length > 12 && <option value="12">Son 12 ay</option>}{years.toReversed().map(y => <option key={y}>{y}</option>)}</select>
      {year && <select className="select" style={{ width: 'auto' }} aria-label="Ay" value={period.slice(5)} onChange={e => setPeriod(e.target.value ? `${year}-${e.target.value}` : year)}><option value="">Bütün yıl</option>{results.filter(r => r.month.startsWith(year)).map(r => <option key={r.month} value={r.month.slice(5)}>{LONG[Number(r.month.slice(5)) - 1]}</option>)}</select>}
      <div className="segmented" role="group" aria-label="Enflasyon"><button type="button" aria-pressed={!real} onClick={() => setReal(false)}>O günün parası</button><button type="button" aria-pressed={real} onClick={() => setReal(true)}>Enflasyon düşülmüş</button></div>
    </div>
    <div className="controls spaced"><div className="segmented" role="group" aria-label="Akışın katı">{stages.map(([key, name]) => <button key={key} type="button" aria-pressed={active === key} onClick={() => go(key)}>{name}</button>)}</div></div>
    {flow && <div className="flow-sums">{([['Maaş', flow.salary, ''], ['Harcama', flow.expenses, ''], ['Artan', flow.salary - flow.expenses, 'signed'], ['Yatırım', flow.invest, 'signed']] as const).map(([name, v, kind]) => <span key={name}>{name} <strong className={kind ? v < 0 ? 'down' : 'up' : ''}>{kind ? signed(v) : text(v)}</strong></span>)}</div>}
    <div ref={ref}>{charts.map((c, i) => <Sankey key={active + i + wide} {...c} wide={wide} label={`Para akışı: ${stages.find(s => s[0] === active)?.[1] ?? ''}`} />)}</div>
    {!flow && <p className="muted">{real ? 'Bu dönemin enflasyonu henüz yayınlanmadı. “O günün parası” ile bakabilirsin.' : 'Bu dönem için akış çıkarılamadı.'}</p>}
    {active === 'holdings' && !held.length && <p className="muted">Bu sınıftaki ürünler işlemlerde yazılı değil; yalnız kapanış tutarı biliniyor: {text(closing)}.</p>}
    {flow && <div className="flow-notes">
      <p>{HELP[active]}</p>
      <p>{flow.months === 1 ? monthName(flow.first) : `${monthName(flow.first)} ile ${monthName(flow.last)} arası, ${flow.months} ay`}. {active === 'sources' && <>Gelen {text(flow.gross)} = duran {text(flow.close)} + azalan {text(flow.gross - flow.close)}. {flow.breaks.length ? `${flow.breaks.length} ayda yazılan getiri, kapanışlar arasındaki farkı tam vermiyor: ${flow.breaks.slice(0, 4).map(monthName).join(', ')}${flow.breaks.length > 4 ? ' ve diğerleri' : ''}.` : 'Bütün ay kapanışları birbirini tutuyor.'}</>}</p>
      {active === 'cards' && cards && <p>{plain(cards.count)} harcama, {text(cards.refunds)} iade. {flow.months} ayın {cards.months} tanesinde kart ekstresi var.{flow.expenses - cards.net <= -0.5 && ` Kart harcaması, kapanışlara yazılan giderden ${text(cards.net - flow.expenses)} fazla.`}</p>}
      {held.length > 0 && Math.abs(closing - worth) > 1 && <p>Son kapanışta bu sınıf {text(closing)}; aradaki {text(Math.abs(closing - worth))} hesaptaki nakitten ya da fiyatların başka günden olmasından gelir.</p>}
      {real && active === 'holdings' && <p>Enflasyonla maliyet, alış ayından son yayınlanan enflasyona kadar büyütülmüş maliyettir.</p>}
      {real && active !== 'holdings' && <p>Tutarlar {monthName(flow.last)} parasıyla, {unit === 'TRY' ? 'Türkiye' : 'ABD'} enflasyonuna göre.{flow.dropped.length > 0 && ` Enflasyonu yayınlanmamış ${flow.dropped.length} ay alınmadı.`}</p>}
      {!real && unit === 'TRY' && active === 'sources' && <p>Her ayın akışı kendi ayının ortalama kuruyla çevrildi; kur etkisi ayrı gösterilir.</p>}
      {active === 'classes' && !current && <p>Ürünler yalnız son kapanışı da içeren dönemlerde açılır.</p>}
    </div>}
  </Card>
}
