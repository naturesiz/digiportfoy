import { useState } from 'react'
import { Link } from 'react-router-dom'
import { monthName, useData, useShow } from '../app/data'
import { Matrix, PairBars } from '../components/charts'
import { PieChart, ScatterChart } from '../components/diagrams'
import { Card, Stat } from '../components/ui'
import { usCpi } from '../engine/cpi'
import { monthlyRate } from '../engine/finance'
import { forwardRisk } from '../engine/forwardRisk'
import type { Opening } from '../engine/history'
import type { MonthResult } from '../engine/months'
import { percent, plain, share } from '../engine/numbers'
import type { RiskPlan } from '../engine/plans'
import { retirement } from '../engine/retirement'
import { measuredRisk, monthsTo, type RiskModel } from '../engine/risk'
import { useHouse } from './useHouse'


/** Dağılım ile riskin dağılımı yan yana; altında sınıf sınıf karşılaştırma ve üç büyük risk kaynağı. */
export function SharesCard({ model, total }: { model: RiskModel; total: number }) {
  const { show } = useShow()
  const parts = model.parts.filter(p => p.weight > 0).toSorted((a, b) => b.weight - a.weight), top = model.parts.toSorted((a, b) => b.contribution - a.contribution).slice(0, 3)
  const eased = model.parts.filter(p => p.contribution < 0)
  // Renk sınıfındır: iki halkada da aynı sıra kullanılır.
  return <Card title="Paran nerede, riskin nerede?">
    <div className="split">
      <section><h3 className="section-title">Portföy</h3><PieChart label="Portföyün sınıflara dağılımı" slices={parts.map(p => ({ name: p.name, value: p.weight * total }))} format={v => show(v)} total={show(total)} /></section>
      <section><h3 className="section-title">Risk</h3><PieChart label="Riskin sınıflara dağılımı" slices={parts.map(p => ({ name: p.name, value: Math.max(0, p.contribution) }))} format={() => ''} total={share(model.risk)} /></section>
    </div>
    {eased.length > 0 && <p className="field-hint">{eased.map(p => p.name).join(', ')} toplam riski azaltıyor; risk halkasında yer kaplamaz.</p>}
    <h3 className="section-title">Paya göre risk</h3>
    <PairBars items={parts.map(p => ({ label: p.name, values: [p.weight, p.contribution] }))} names={['Portföydeki pay', 'Riskteki pay']} format={share} />
    <p className="field-hint">En çok risk {top.map(p => `${p.name} (${share(p.contribution)})`).join(', ')} kaynaklı; üçü riskin {share(top.reduce((s, p) => s + p.contribution, 0))} kadarı. Turuncu çubuk maviden uzunsa o sınıf yer kapladığından çok risk taşır.</p>
  </Card>
}

/** Her sınıfın kendi riski ve beklenen getirisi, portföyün tamamıyla birlikte. */
export function RiskReturnCard({ plan, model }: { plan: RiskPlan; model: RiskModel }) {
  const held = plan.classes.flatMap(c => { const p = model.parts.find(x => x.name === c.name && x.weight > 0); return p ? [{ ...c, weight: p.weight }] : [] })
  const reach = Math.ceil(Math.max(...held.map(c => c.risk), model.risk) * 10) * 10
  return <Card title="Hangi sınıf ne kadar risk, ne kadar getiri?">
    <ScatterChart label="Sınıfların riski ve beklenen getirisi" range={[0, reach]} xName="Yıllık risk, %" yName="Beklenen getiri, %" format={v => plain(v, 0)} dots={[
      ...held.map(c => ({ x: c.risk * 100, y: c.expected * 100, name: c.name, tip: <><strong>{c.name}</strong>Risk {share(c.risk)}<br />Beklenen {share(c.expected)}<br />Portföyde {share(c.weight)}</> })),
      { x: model.risk * 100, y: model.expected * 100, name: 'Portföyün', strong: true, tip: <><strong>Portföyün</strong>Risk {share(model.risk)}<br />Beklenen {share(model.expected)}</> },
    ]} />
    <p className="field-hint">Sola ve yukarı gitmek iyidir. Büyük nokta portföyün tamamı; sınıflar birlikte hareket etmediği için riski, tek tek sınıfların ortalamasından düşüktür. TL varlıkların riski TL cinsindendir, kur riski yalnız portföyün tamamına eklenir.</p>
  </Card>
}

export function CorrelationCard({ plan, model }: { plan: RiskPlan; model: RiskModel }) {
  const held = plan.classes.flatMap((c, i) => model.parts.some(p => p.name === c.name && p.weight > 0) ? [{ name: c.name, i }] : [])
  if (held.length < 2) return null
  return <Card title="Sınıflar ne kadar birlikte hareket ediyor?">
    <Matrix label="Sınıflar arasındaki korelasyon" corner="" columns={held.map(c => ({ text: c.name }))}
      rows={held.map(r => ({ text: r.name, cells: held.map(c => { const v = plan.correlation[r.i]![c.i]!; return r.i === c.i ? { text: '–', tone: 0 } : { text: plain(v, 2), tone: 0.35 - v } }) }))} />
    <p className="field-hint">1 hep birlikte, 0 ilgisiz, eksi ters yönde. Yeşil çiftler riski dağıtır, kırmızı çiftler aynı anda düşer. Sayılar senin varsayımların.</p>
  </Card>
}

const DROPS = [0.2, 0.3, 0.4, 0.5]
const strength = (left: number, buffer: number) => left >= buffer * 1.5 ? ['badge-success', 'Güçlü'] : left >= buffer ? ['badge-success', 'Yeterli'] : left > 0 ? ['badge-warning', 'Zayıf'] : ['badge-danger', 'Yetmiyor']
/** Büyük bir düşüş: ne kadar sürede toparlanır, ev alımına ne yapar? */
export function ShockCard({ expected, recent }: { expected: number; recent: number }) {
  const { results, plans } = useData(), { show } = useShow(), { plan, result } = useHouse(), retire = plans.find(p => p.id === 'retirement')
  // Emeklilik planı varsa iki sayfa aynı aylık katkıyla hesaplar.
  const contribution = (retire && retirement(results, retire, usCpi, plans)?.contribution) ?? recent
  const [drop, setDrop] = useState(0.3)
  const now = results.at(-1)!.close, after = now * (1 - drop), monthly = monthlyRate(expected), back = monthsTo(after, now, monthly, contribution)
  const target = [100_000, 250_000, 500_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000].find(v => v > now * 1.02), plainWay = target ? monthsTo(now, target, monthly, contribution) : null, shocked = target ? monthsTo(after, target, monthly, contribution) : null
  const rows = result ? ([['Bugün', result.today], ['İlk uygun ay', result.first], ['En dengeli ay', result.best], ['Rahat alım', result.safe]] as const).filter(r => r[1]) : []
  return <Card title="Büyük bir düşüş gelirse">
    <div className="controls spaced"><div className="segmented" role="group" aria-label="Düşüş">{DROPS.map(d => <button key={d} type="button" aria-pressed={d === drop} onClick={() => setDrop(d)}>%{plain(d * 100, 0)}</button>)}</div></div>
    <div className="grid grid-3">
      <Stat label="Portföyün iner" hint={`Bugün ${show(now)}`}>{show(after)}</Stat>
      <Stat label="Bugünkü yerine döner" hint={`Ayda ${show(contribution)} katkı ve yılda ${share(expected)} getiriyle; enflasyon düşülmez`}>{back === null ? 'Dönmüyor' : back < 24 ? `${back} ayda` : `${plain(back / 12, 1)} yılda`}</Stat>
      {target && plainWay !== null && <Stat label={`${show(target)} hedefi`} hint={`Düşüş olmazsa ${plainWay} ay sonra`}>{shocked === null ? 'Ulaşılmıyor' : `${shocked - plainWay} ay gecikir`}</Stat>}
    </div>
    {plan && rows.length > 0 ? <><h3 className="section-title">Düşüş tam peşinattan önce gelirse</h3><div className="table-wrap"><table className="table">
      <thead><tr><th>Ev alımı</th><th className="n wide">Peşinattan sonra</th><th className="n">Düşüş olursa</th><th className="n">Dayanma</th></tr></thead>
      <tbody>{rows.map(([name, m]) => { const left = m!.portfolio * (1 - drop) - plan.downPayment, [badge, word] = strength(left, plan.buffer)
        return <tr key={name}><td><strong>{name}</strong><small>{monthName(m!.month)}</small></td><td className="n wide">{show(m!.afterDown)}</td><td className="n">{show(left)}</td><td className="n"><span className={'badge ' + badge}>{word}</span></td></tr> })}</tbody>
    </table></div><p className="field-hint">Peşinat büyük bir çıkıştır; hemen önce gelen düşüşte aynı evi daha az parayla alırsın. “Yeterli”, ev planındaki {show(plan.buffer)} sınırının üstünde kalmaktır.</p></>
      : <p className="field-hint"><Link className="link" to="/analiz/ev"><u>Ev planını</u></Link> yazarsan düşüşün peşinata etkisi de burada çıkar.</p>}
  </Card>
}

export function OpeningsCard({ list }: { list: Opening[] }) {
  return <Card title="Olumlu işaretler"><div className="table-wrap"><table className="table"><tbody>{list.map(o => <tr key={o.label}><td><strong>{o.label}</strong><small>{o.text}</small><small>{o.then}</small></td>
    <td className="n"><span className={'badge ' + (o.state === 'ok' ? 'badge-success' : '')}>{o.state === 'ok' ? 'Var' : o.state === 'warn' ? 'Yok' : 'Veri az'}</span></td></tr>)}</tbody></table></div></Card>
}

const FORMULAS: Array<[string, string]> = [
  ['Beklenen getiri', 'Her sınıfın payı × beklenen getirisi, toplamı.'],
  ['Yıllık risk', 'Payların, risklerin ve korelasyonların birlikte hesabı: √(Σ payᵢ × payⱼ × riskᵢ × riskⱼ × korelasyonᵢⱼ). TL varlıklara kurun riski ayrıca girer.'],
  ['Riskteki pay', 'Sınıfın payı × portföyün riskine etkisi ÷ toplam risk. Hepsinin toplamı %100’dür.'],
  ['Sharpe', '(Beklenen getiri − risksiz oran) ÷ yıllık risk. Aylığı, yıllığın √12’ye bölümüdür.'],
  ['Sortino', 'Sharpe gibi, ama yalnız risksiz oranın altında kalan ayları risk sayar. Son 12 aydan.'],
  ['Calmar', 'Yıllık ortalama getiri ÷ en derin düşüş.'],
  ['Kötü bir yılda (VaR)', '1,645 × yıllık risk − beklenen getiri. Bunun ötesindeki yılların ortalaması CVaR’dır.'],
  ['Dağıtmanın katkısı', 'Sınıfların risklerinin ağırlıklı ortalaması ÷ portföyün riski.'],
  ['Beta', 'Portföyün Nasdaq ile birlikte oynaması ÷ Nasdaq’ın kendi oynaması.'],
]
export function FormulasCard() {
  return <Card title="Nasıl hesaplanıyor?"><details><summary className="link">Hesapları göster</summary>
    <p className="formula" role="img" aria-label="Risk payı eşittir ağırlık çarpı oynaklık çarpı korelasyon, bölü portföyün riski"><span>Risk payı =</span><span className="frac"><span>w × σ × ρ</span><span>σ<sub>p</sub></span></span></p>
    <p className="field-hint">w: sınıfın portföydeki payı. σ: sınıfın oynaklığı. ρ: portföyün tamamıyla birlikte hareket etme derecesi. σ<sub>p</sub>: portföyün toplam riski.</p>
    <div className="table-wrap"><table className="table"><tbody>{FORMULAS.map(([name, text]) => <tr key={name}><td><strong>{name}</strong><small>{text}</small></td></tr>)}</tbody></table></div></details></Card>
}

const BANDS = [[80, 'Kritik', 'badge-danger'], [60, 'Yüksek', 'badge-warning'], [30, 'Orta', 'badge-warning'], [0, 'Düşük', 'badge-success']] as const
/** Bundan sonrası için tek puan ve hangi parçanın ne kadar eklediği. */
export function ForwardCard({ liquid }: { liquid: number }) {
  const { results, plans } = useData(), { plan: house, result } = useHouse(), last = results.at(-1)!
  const plan = plans.find(p => p.id === 'retirement'), r = plan && retirement(results, plan, usCpi, plans)
  const mean = (list: MonthResult[]) => list.length === 3 && list.every(x => x.record.expenses !== null) ? list.reduce((s, x) => s + x.record.expenses!, 0) / 3 : null
  const spent = results.slice(-12).flatMap(x => x.record.expenses ?? []), now = mean(results.slice(-3)), before = mean(results.slice(-6, -3)), end = result?.outcome(result.nearest.index)
  const { total, sources, missing } = forwardRisk({
    percent: (v, signed) => signed ? percent(v) : share(v), hasHouse: Boolean(house && result), coverage: r ? r.cases[1].ratio ?? 2 : null, runway: spent.length ? liquid / Math.max(1, spent.reduce((s, v) => s + v, 0) / spent.length) : null, drawdown: last.drawdown,
    burden: result?.nearest.burden ?? null, divergence: end && end.without > 0 ? (end.without - end.withHouse - end.equity) / end.without : null,
    shortMonths: results.length - 1 - results.findLastIndex(x => x.record.salary === null || x.record.expenses === null || x.record.salary >= x.record.expenses),
    expenseGrowth: now !== null && before ? now / before - 1 : null, volatility: measuredRisk(results.slice(-12), 0, () => null)?.volatility ?? null,
  })
  const band = total === null ? null : BANDS.find(b => total >= b[0])!, rows = sources.toSorted((a, b) => b.weight * (b.level ?? 0) - a.weight * (a.level ?? 0))
  return <Card title="Bundan sonrası için risk puanı">
    <div className="stat">{total === null ? 'Veri eksik' : <>{plain(total, 0)} <span className="muted" style={{ fontSize: '0.5em' }}>/ 100</span> <span className={'badge ' + band![2]}>{band![1]}</span></>}</div>
    <p className="muted">{total === null ? `Eksik: ${missing.join(', ')}. Eksik veri düşük risk sayılmaz, bu yüzden puan yazılmaz.` : '0 rahat, 100 kritik. Skor sayfasındaki puan geçmişi anlatır, bu ise ileriyi; ikisi karşılaştırılmaz.'}</p>
    <div className="table-wrap"><table className="table"><thead><tr><th>Neden</th><th className="n">Seviye</th><th className="n">Puana katkısı</th></tr></thead>
      <tbody>{rows.map(s => <tr key={s.label}><td><strong>{s.label}</strong><small>{s.text}</small></td><td className="n">{s.level === null ? '–' : plain(s.level, 0)}</td><td className="n">{s.level === null ? '–' : `${plain(s.level * s.weight, 1)} / ${plain(s.weight * 100, 0)}`}</td></tr>)}</tbody></table></div>
  </Card>
}
