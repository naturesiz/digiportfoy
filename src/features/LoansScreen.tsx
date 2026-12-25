import { useState } from 'react'
import { amount, localToday, monthName, shortMonth, useData } from '../app/data'
import { StackChart } from '../components/diagrams'
import { AnalysisHeader, FromFile, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Confirm, Empty, Field, Money, Notice, NumberInput, Stat } from '../components/ui'
import { deleteLoan, saveLoan } from '../db/repo'
import { usCpi } from '../engine/cpi'
import { DOLLAR_RISE, lifetimeCost, loanResult, presentValue, projectedRate, type Instalment, type LoanCost } from '../engine/loans'
import { trCpi, usdTryRates } from '../engine/market'
import { compact, parseInput, plain } from '../engine/numbers'
import type { Loan } from '../engine/plans'
import type { Unit } from '../engine/positions'
import { goldOunce, lastGoldMonth, OUNCE } from '../engine/world'

const SPECS: ReadonlyArray<Spec<'name' | 'month' | 'principal' | 'monthlyRate' | 'months' | 'usdTry' | 'closed'>> = [
  { key: 'name', label: 'Adı', kind: 'text' }, { key: 'month', label: 'Çekildiği ay', kind: 'month', hint: 'İlk taksit bir sonraki ay' },
  { key: 'principal', label: 'Tutar, ₺', kind: 'number' }, { key: 'monthlyRate', label: 'Aylık faiz, %', kind: 'rate', hint: 'Vergiler dahil' },
  { key: 'months', label: 'Vade, ay', kind: 'number' }, { key: 'usdTry', label: 'O günkü USD/TL', kind: 'number', empty: true, hint: 'Boşsa o ayın TCMB ortalaması', hide: t => t.month! > localToday().slice(0, 7) },
  { key: 'closed', label: 'Erken kapatıldığı ay', kind: 'month', empty: true, hint: 'Vadesinde bitiyorsa boş bırak', hide: t => t.month! > localToday().slice(0, 7) },
]

const goldUsd = (month: string) => { const ounce = goldOunce(month > lastGoldMonth ? lastGoldMonth : month); return ounce && ounce / OUNCE }
const result = (loan: Loan, now: string, usdTry: number | null) => loanResult(loan, now, { rates: usdTryRates, usdTry, usCpi, trCpi, goldUsd })
/** Geçmiş taksit o ayın kuruyla, bugünkü borç bugünün, gelecek taksit yılda %25 artan kurla çevrilir. */
const rateFor = (month: string, now: string, usdTry: number | null) => month > now ? usdTry && projectedRate(usdTry, now, month) : month === now ? usdTry : usdTryRates[month]?.average ?? usdTry
const total = (list: Instalment[], pick: (x: Instalment) => number, unit: Unit, now: string, usdTry: number | null) =>
  list.reduce<number | null>((s, x) => { const rate = unit === 'TRY' ? 1 : rateFor(x.month, now, usdTry); return s === null || !rate ? null : s + pick(x) / rate }, 0)

export default function LoansScreen() {
  const { loans, usdTry } = useData()
  const [editing, setEditing] = useState<Loan | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Loan | null>(null)
  const now = localToday().slice(0, 7)
  const list = loans.toSorted((a, b) => a.month < b.month ? 1 : -1)
  return <>
    <AnalysisHeader title="Kredi" subtitle="Borç bugüne kadar kazandırdı mı, kaybettirdi mi"><button className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>Kredi ekle</button></AnalysisHeader>
    {!list.length && <Card><Empty title="Kayıtlı kredi yok">Kredinin tutarını, faizini ve vadesini ekle; kalan borç ve gerçek maliyeti burada çıksın. <FromFile /></Empty></Card>}
    {list.length > 1 && <Compare list={list} now={now} usdTry={usdTry} />}
    {list.map(loan => <LoanCard key={loan.id} loan={loan} now={now} usdTry={usdTry} onEdit={() => setEditing(loan)} onDelete={() => setDeleting(loan)} />)}
    {list.length > 0 && <WorthCard list={list} />}
    {editing && <PlanDialog title={editing === 'new' ? 'Yeni kredi' : 'Krediyi düzenle'} specs={SPECS} initial={editing === 'new' ? {} : editing} onClose={() => setEditing(null)}
      onSave={v => saveLoan({ ...v, id: editing === 'new' ? crypto.randomUUID() : editing.id, updatedAt: Date.now() })} />}
    {deleting && <Confirm title={`${deleting.name} silinsin mi?`} action="Sil" onClose={() => setDeleting(null)} onConfirm={() => deleteLoan(deleting.id)}>Kredi kaydı bütün cihazlarından silinir.</Confirm>}
  </>
}

function LoanCard({ loan, now, usdTry, onEdit, onDelete }: { loan: Loan; now: string; usdTry: number | null; onEdit: () => void; onDelete: () => void }) {
  const { unit } = useData()
  const r = result(loan, now, usdTry)
  const at = (month: string) => rateFor(month, now, usdTry), startRate = r.drawn ? r.usdTry : at(loan.month)
  const tl = (v: number, rate = usdTry) => <Money value={unit === 'TRY' ? v : rate ? v / rate : null} />
  const spent = (pick: (x: Instalment) => number, list: Instalment[]) => total(list, pick, unit, now, usdTry)
  const paid = r.rows.slice(0, r.paidCount), lastRate = paid.length ? at(paid.at(-1)!.month) : usdTry
  const rows: Array<[string, string, LoanCost | null]> = !r.drawn ? [unit === 'USD' ? ['Dolar olarak', 'Her taksit kendi ayının tahmini kuruyla', lifetimeCost(loan, at)] : ['TL olarak', 'Enflasyon hesaba katılmadan', lifetimeCost(loan, () => 1)]] : unit === 'USD' ? [
    ['Dolar olarak', 'Her tutar kendi ayının kuruyla', r.usd], ['Dolar enflasyonu da düşülünce', 'Kredinin çekildiği ayın dolarıyla', r.realUsd],
  ] : [
    ['TL olarak', 'Enflasyon hesaba katılmadan', { received: loan.principal, paid: r.paidTl, left: r.balance, gain: loan.principal - r.paidTl - r.balance }],
    ['TL enflasyonu düşülünce', 'Bugünkü lirayla, TÜFE’ye göre', r.realTl],
  ]
  // Gramlar, bugünkü altın fiyatıyla seçilen para birimine çevrilir.
  const gram = goldUsd(now), price = gram && (unit === 'USD' ? gram : usdTry && gram * usdTry), g = r.gold
  if (r.drawn && g && price) rows.push(['Altın olarak', `Aldığın parayla altın alsaydın; ${plain(g.received, 1)} gram alır, ${plain(g.paid + g.left, 1)} gram öderdin`, { received: g.received * price, paid: g.paid * price, left: g.left * price, gain: g.gain * price }])
  return <Card title={loan.name} action={<span><button className="btn btn-ghost btn-sm" aria-label={`${loan.name} kredisini düzenle`} onClick={onEdit}>Düzenle</button><button className="btn btn-ghost btn-sm" aria-label={`${loan.name} kredisini sil`} onClick={onDelete}>Sil</button></span>}>
    <p className="muted" style={{ marginBottom: 'var(--space-4)' }}>{monthName(loan.month)}, {tl(loan.principal, startRate)}, aylık %{plain(loan.monthlyRate * 100, 2)}, {loan.months} ay{startRate ? `, ${r.drawn ? '' : 'tahmini '}kur ${plain(startRate, 2)}` : ''}</p>
    <div className="grid grid-3">
      <Stat label="Kalan borç" hint={!r.drawn ? `${monthName(loan.month)} ayında çekilecek; ${monthName(r.endMonth)} biter` : r.closed ? `${r.paidCount} taksitten sonra, ${monthName(r.closed)} kapatıldı` : r.balance > 0 ? `${r.paidCount} / ${loan.months} taksit; ${monthName(r.endMonth)} biter` : 'Kapandı'}>{tl(r.balance)}</Stat>
      <Stat label="Aylık taksit" hint={!r.drawn ? 'İlk taksit' : <>Toplam ödenen {unit === 'TRY' ? tl(r.paidTl) : <Money value={r.usd?.paid ?? null} />}{r.payoff > 0 && <>, {tl(r.payoff, lastRate)} kapatırken</>}</>}>{tl(r.payment, !r.drawn ? at(r.rows[0]!.month) : r.closed ? lastRate : usdTry)}</Stat>
      {r.closed ? <Stat label="Ödenen faiz" hint={<>Vadesine kadar sürseydi <Money value={spent(x => x.interest, r.rows)} /></>}><Money value={spent(x => x.interest, paid)} /></Stat> : <Stat label="Toplam faiz" hint={<>Bugüne kadar <Money value={spent(x => x.interest, paid)} /></>}><Money value={spent(x => x.interest, r.rows)} /></Stat>}
    </div>
    <div className="table-wrap" style={{ marginTop: 'var(--space-4)' }}><table className="table">
      <thead><tr><th>{!r.drawn ? 'Vadesi bitince' : r.balance > 0 ? 'Bugün kapatsan' : 'Kapandığında'}</th><th className="n">Sonuç</th><th className="n">Alınan</th><th className="n">Ödenen</th><th className="n">Kalan</th></tr></thead>
      <tbody>{rows.map(([label, hint, c]) => <tr key={label}><td><strong>{label}</strong><small>{hint}</small></td><td className="n"><Money value={c?.gain ?? null} signed /></td>{([c?.received, c?.paid, c?.left] as const).map((v, i) => <td key={i} className="n"><Money value={v ?? null} /></td>)}</tr>)}</tbody></table></div>
    <p className="field-hint">Sonuç = alınan − ödenen − kalan. Artı ise kredi kazandırmış, eksi ise maliyet. Çizgi (–), o ayların kuru ya da enflasyonu bilinmiyor demektir.{unit === 'USD' && r.endMonth > now && ` Gelecek ayların kuru, dolar yılda %${plain(DOLLAR_RISE * 100, 0)} artar diye hesaplanır.`}</p>
    <InstalmentChart rows={r.closed ? r.rows.slice(0, r.paidCount) : r.rows} rate={at} />
    <details><summary className="btn btn-ghost btn-sm">Taksitler</summary><div className="table-wrap"><table className="table">
      <thead><tr><th>Ay</th><th className="n">Faiz</th><th className="n">Anapara</th><th className="n">Kalan</th></tr></thead>
      <tbody>{(r.closed ? r.rows.slice(0, r.paidCount) : r.rows).map(x => <tr key={x.n} className={x.paid ? 'subtle' : undefined}><td>{x.n}. {shortMonth(x.month)}{x.paid && <small>Ödendi</small>}</td><td className="n">{tl(x.interest, at(x.month))}</td><td className="n">{tl(x.principal, at(x.month))}</td><td className="n">{tl(x.balance, at(x.month))}</td></tr>)}</tbody>
    </table></div></details>
  </Card>
}

/** Taksitin ne kadarı faiz, ne kadarı borcun kendisi; uzun kredide üçer aylık toplanır. */
function InstalmentChart({ rows, rate }: { rows: Instalment[]; rate: (month: string) => number | null }) {
  const { unit } = useData(), size = rows.length > 48 ? 3 : 1
  const own = (v: number, month: string) => { const r = unit === 'TRY' ? 1 : rate(month); return r ? v / r : 0 }, text = (v: number) => amount(v, unit)
  const columns = Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, i * size + size)).map(list => {
    const interest = list.reduce((s, x) => s + own(x.interest, x.month), 0), principal = list.reduce((s, x) => s + own(x.principal, x.month), 0), last = list.at(-1)!
    return { label: shortMonth(last.month), parts: [principal, interest], tip: <><strong>{text(principal + interest)}</strong>Borçtan düşen {text(principal)}<br />Faiz {text(interest)}<br />Kalan {text(own(last.balance, last.month))}<br />{monthName(last.month)}{size > 1 && ', üç ay'}</> }
  })
  return rows.length < 2 ? null : <div className="section-gap"><h3 className="section-title">Taksitin içi</h3><StackChart label="Taksitlerde faiz ve anapara" names={['Borçtan düşen', 'Faiz']} format={compact} columns={columns} /></div>
}

function Compare({ list, now, usdTry }: { list: Loan[]; now: string; usdTry: number | null }) {
  const { unit } = useData()
  const rows = list.map(loan => { const r = result(loan, now, usdTry), used = r.closed ? r.rows.slice(0, r.paidCount) : r.rows, interest = total(used, x => x.interest, unit, now, usdTry)
    const first = r.drawn ? r.usdTry : rateFor(loan.month, now, usdTry), principal = unit === 'TRY' ? loan.principal : first ? loan.principal / first : null
    return { loan, r, interest, principal, gain: !r.drawn ? null : unit === 'TRY' ? r.realTl?.gain ?? null : r.usd?.gain ?? null } })
  const max = Math.max(1, ...rows.map(x => (x.principal ?? 0) + (x.interest ?? 0)))
  return <Card title="Krediler yan yana">
    {rows.map(x => <div key={x.loan.id} className="bar-row"><span>{x.loan.name}</span><span className="split"><i style={{ width: `${(x.principal ?? 0) / max * 100}%` }} /><i className="second" style={{ width: `${(x.interest ?? 0) / max * 100}%` }} /></span><span className="num"><Money value={x.principal === null || x.interest === null ? null : x.principal + x.interest} /></span></div>)}
    <div className="legend"><span><i className="swatch" />Alınan para</span><span><i className="swatch second" />Faiz</span></div>
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Kredi karşılaştırması"><table className="table">
      <thead><tr><th>Kredi</th><th className="n">Alınan</th><th className="n">Aylık faiz</th><th className="n">Vade</th><th className="n">Toplam faiz</th><th className="n">Bugüne kadar sonuç</th></tr></thead>
      <tbody>{rows.map(x => <tr key={x.loan.id}><td><strong>{x.loan.name}</strong><small>{monthName(x.loan.month)}</small></td><td className="n"><Money value={x.principal} /></td><td className="n">%{plain(x.loan.monthlyRate * 100, 2)}</td><td className="n">{x.loan.months} ay{x.r.closed && <small>{x.r.paidCount} ayda kapandı</small>}</td><td className="n"><Money value={x.interest} /></td><td className="n"><Money value={x.gain} signed /></td></tr>)}</tbody></table></div>
    <p className="field-hint">Sonuç {unit === 'TRY' ? 'TL enflasyonu düşülerek' : 'her tutar kendi ayının kuruyla'} hesaplanır; artı ise kredi kazandırmış.</p>
  </Card>
}

/** Taksitlerin çekildiği günkü değeri, yazılan yıllık değer kaybına göre. Yalnız denemedir, kaydedilmez. */
function WorthCard({ list }: { list: Loan[] }) {
  const { unit, usdTry, today } = useData()
  const [text, setText] = useState(() => { const last = Object.keys(usdTryRates).sort().at(-1)!, now = trCpi(last), before = trCpi(`${Number(last.slice(0, 4)) - 1}${last.slice(4)}`); return now && before ? plain((now.value / before.value - 1) * 100, 1) : '30' })
  const rate = parseInput(text), ok = rate !== null && rate >= 0 && rate <= 500
  const money = (v: number, loan: Loan) => { const r = unit === 'TRY' ? 1 : loan.usdTry ?? rateFor(loan.month, today.slice(0, 7), usdTry); return r ? v / r : null }
  return <Card title="Taksitlerin gerçek yükü (net bugünkü değer)">
    <div className="form-grid spaced wide"><Field label="Para yılda ne kadar değer kaybediyor, %" hint="Başlangıçta son yayınlanan yıllık TÜFE yazar">{id => <NumberInput id={id} value={text} onChange={setText} />}</Field></div>
    {!ok ? <Notice kind="error">0 ile 500 arasında bir oran yaz.</Notice> : <div className="table-wrap"><table className="table">
      <thead><tr><th>Kredi</th><th className="n">Taksitlerin değeri</th><th className="n">Sonuç</th></tr></thead>
      <tbody>{list.map(loan => { const v = presentValue(loan, rate / 100); return <tr key={loan.id}><td><strong>{loan.name}</strong><small>Yıllık bileşik faizi %{plain(v.yearly * 100, 1)}; değer kaybı bunun üstündeyse kredi kazandırır</small></td><td className="n"><Money value={money(v.value, loan)} /></td><td className="n"><Money value={money(v.gain, loan)} signed /></td></tr> })}</tbody></table></div>}
    <p className="field-hint">Her taksit, krediyi çektiğin günkü parayla kaç lira ettiğine çevrilir ve aldığın tutarla karşılaştırılır.{unit === 'USD' && ' Tutarlar o günün kuruyla dolara çevrildi.'}</p>
  </Card>
}
