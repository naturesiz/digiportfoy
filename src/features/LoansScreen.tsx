import { useState } from 'react'
import { localToday, monthName, shortMonth, useData } from '../app/data'
import { AnalysisHeader, FromFile, PlanDialog, type Spec } from '../components/PlanForm'
import { Card, Confirm, Empty, Money, Stat } from '../components/ui'
import { deleteLoan, saveLoan } from '../db/repo'
import { usCpi } from '../engine/cpi'
import { loanResult, type Instalment, type LoanCost } from '../engine/loans'
import { trCpi, usdTryRates } from '../engine/market'
import { plain } from '../engine/numbers'
import type { Loan } from '../engine/plans'

const SPECS: ReadonlyArray<Spec<'name' | 'month' | 'principal' | 'monthlyRate' | 'months' | 'usdTry' | 'closed'>> = [
  { key: 'name', label: 'Adı', kind: 'text' }, { key: 'month', label: 'Çekildiği ay', kind: 'month', hint: 'İlk taksit bir sonraki ay' },
  { key: 'principal', label: 'Tutar, ₺', kind: 'number' }, { key: 'monthlyRate', label: 'Aylık faiz, %', kind: 'rate', hint: 'Vergiler dahil' },
  { key: 'months', label: 'Vade, ay', kind: 'number' }, { key: 'usdTry', label: 'O günkü USD/TL', kind: 'number', empty: true, hint: 'Boşsa o ayın TCMB ortalaması' },
  { key: 'closed', label: 'Erken kapatıldığı ay', kind: 'month', empty: true, hint: 'Vadesinde bitiyorsa boş bırak' },
]

export default function LoansScreen() {
  const { loans, usdTry } = useData()
  const [editing, setEditing] = useState<Loan | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Loan | null>(null)
  const now = localToday().slice(0, 7)
  const list = loans.toSorted((a, b) => a.month < b.month ? 1 : -1)
  return <>
    <AnalysisHeader title="Kredi" subtitle="Borç bugüne kadar kazandırdı mı, kaybettirdi mi"><button className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>Kredi ekle</button></AnalysisHeader>
    {!list.length && <Card><Empty title="Kayıtlı kredi yok">Kredinin tutarını, faizini ve vadesini ekle; kalan borç ve gerçek maliyeti burada çıksın. <FromFile /></Empty></Card>}
    {list.map(loan => <LoanCard key={loan.id} loan={loan} now={now} usdTry={usdTry} onEdit={() => setEditing(loan)} onDelete={() => setDeleting(loan)} />)}
    {editing && <PlanDialog title={editing === 'new' ? 'Yeni kredi' : 'Krediyi düzenle'} specs={SPECS} initial={editing === 'new' ? {} : editing} onClose={() => setEditing(null)}
      onSave={v => saveLoan({ ...v, id: editing === 'new' ? crypto.randomUUID() : editing.id, updatedAt: Date.now() })} />}
    {deleting && <Confirm title={`${deleting.name} silinsin mi?`} action="Sil" onClose={() => setDeleting(null)} onConfirm={() => deleteLoan(deleting.id)}>Kredi kaydı bütün cihazlarından silinir.</Confirm>}
  </>
}

function LoanCard({ loan, now, usdTry, onEdit, onDelete }: { loan: Loan; now: string; usdTry: number | null; onEdit: () => void; onDelete: () => void }) {
  const { unit } = useData()
  const r = loanResult(loan, now, { rates: usdTryRates, usdTry, usCpi, trCpi })
  /** Taksit o ayın, bugünkü borç bugünün kuruyla çevrilir. */
  const at = (month: string) => month >= now ? usdTry : usdTryRates[month]?.average ?? usdTry
  const tl = (v: number, rate = usdTry) => <Money value={unit === 'TRY' ? v : rate ? v / rate : null} />
  const spent = (pick: (x: Instalment) => number, list: Instalment[]) => unit === 'TRY' ? list.reduce((s, x) => s + pick(x), 0) : list.reduce<number | null>((s, x) => { const rate = at(x.month); return s === null || !rate ? null : s + pick(x) / rate }, 0)
  const paid = r.rows.slice(0, r.paidCount), lastRate = paid.length ? at(paid.at(-1)!.month) : usdTry
  const rows: Array<[string, string, LoanCost | null]> = unit === 'USD' ? [
    ['Dolar olarak', 'Her tutar kendi ayının kuruyla', r.usd], ['Dolar enflasyonu da düşülünce', 'Kredinin çekildiği ayın dolarıyla', r.realUsd],
  ] : [
    ['TL olarak', 'Enflasyon hesaba katılmadan', { received: loan.principal, paid: r.paidTl, left: r.balance, gain: loan.principal - r.paidTl - r.balance }],
    ['TL enflasyonu düşülünce', 'Bugünkü lirayla, TÜFE’ye göre', r.realTl],
  ]
  return <Card title={loan.name} action={<span><button className="btn btn-ghost btn-sm" aria-label={`${loan.name} kredisini düzenle`} onClick={onEdit}>Düzenle</button><button className="btn btn-ghost btn-sm" aria-label={`${loan.name} kredisini sil`} onClick={onDelete}>Sil</button></span>}>
    <p className="muted" style={{ marginBottom: 'var(--space-4)' }}>{monthName(loan.month)}, {tl(loan.principal, r.usdTry)}, aylık %{plain(loan.monthlyRate * 100, 2)}, {loan.months} ay{r.usdTry ? `, kur ${plain(r.usdTry, 2)}` : ''}</p>
    <div className="grid grid-3">
      <Stat label="Kalan borç" hint={r.closed ? `${r.paidCount} taksitten sonra, ${monthName(r.closed)} kapatıldı` : r.balance > 0 ? `${r.paidCount} / ${loan.months} taksit; ${monthName(r.endMonth)} biter` : 'Kapandı'}>{tl(r.balance)}</Stat>
      <Stat label="Aylık taksit" hint={<>Toplam ödenen {unit === 'TRY' ? tl(r.paidTl) : <Money value={r.usd?.paid ?? null} />}{r.payoff > 0 && <>, {tl(r.payoff, lastRate)} kapatırken</>}</>}>{tl(r.payment, r.closed ? lastRate : usdTry)}</Stat>
      {r.closed ? <Stat label="Ödenen faiz" hint={<>Vadesine kadar sürseydi <Money value={spent(x => x.interest, r.rows)} /></>}><Money value={spent(x => x.interest, paid)} /></Stat> : <Stat label="Toplam faiz" hint={<>Bugüne kadar <Money value={spent(x => x.interest, paid)} /></>}><Money value={spent(x => x.interest, r.rows)} /></Stat>}
    </div>
    <div className="table-wrap" style={{ marginTop: 'var(--space-4)' }}><table className="table">
      <thead><tr><th>{r.balance > 0 ? 'Bugün kapatsan' : 'Kapandığında'}</th><th className="n">Sonuç</th><th className="n">Alınan</th><th className="n">Ödenen</th><th className="n">Kalan</th></tr></thead>
      <tbody>{rows.map(([label, hint, c]) => <tr key={label}><td><strong>{label}</strong><small>{hint}</small></td><td className="n"><Money value={c?.gain ?? null} signed /></td>{([c?.received, c?.paid, c?.left] as const).map((v, i) => <td key={i} className="n"><Money value={v ?? null} /></td>)}</tr>)}</tbody></table></div>
    <p className="field-hint">Sonuç = alınan − ödenen − kalan. Artı ise kredi kazandırmış, eksi ise maliyet. Çizgi (–), o ayların kuru ya da enflasyonu bilinmiyor demektir.</p>
    <details><summary className="btn btn-ghost btn-sm">Taksitler</summary><div className="table-wrap"><table className="table">
      <thead><tr><th>Ay</th><th className="n">Faiz</th><th className="n">Anapara</th><th className="n">Kalan</th></tr></thead>
      <tbody>{(r.closed ? r.rows.slice(0, r.paidCount) : r.rows).map(x => <tr key={x.n} className={x.paid ? 'subtle' : undefined}><td>{x.n}. {shortMonth(x.month)}{x.paid && <small>Ödendi</small>}</td><td className="n">{tl(x.interest, at(x.month))}</td><td className="n">{tl(x.principal, at(x.month))}</td><td className="n">{tl(x.balance, at(x.month))}</td></tr>)}</tbody>
    </table></div></details>
  </Card>
}
