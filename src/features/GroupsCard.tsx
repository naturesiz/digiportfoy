import { useState } from 'react'
import { amount, monthName, shortMonth, signedAmount, useData } from '../app/data'
import { Matrix, ShareBars } from '../components/charts'
import { StackChart } from '../components/diagrams'
import { usePeriod } from '../components/period'
import { Card, Money, Rate } from '../components/ui'
import { setMeta } from '../db/repo'
import type { CpiLookup } from '../engine/cpi'
import { balanceAfter, monthsBetween } from '../engine/finance'
import { accountResults, classMonths, shiftMonth, splitFrom, type MonthResult } from '../engine/months'
import { compact, percent, share } from '../engine/numbers'


/** Hesap hesap: TL ve döviz payı, ayın ve yılın kârı, enflasyon düşülmüş hâli. */
export function AccountsCard({ results, cpi }: { results: MonthResult[]; cpi: CpiLookup }) {
  const { accounts, unit } = useData()
  const last = results.at(-1)
  if (!last) return null
  const start = shiftMonth(results.find(r => r.month.startsWith(last.month.slice(0, 4)))!.month, -1), before = shiftMonth(last.month, -1)
  const rise = (from: string) => { const a = cpi(from), b = cpi(last.month); return a && b ? b.value / a.value : null }
  const year = rise(start), month = rise(before), list = accountResults(results, accounts)
  const real = (rate: number | null, prices: number | null) => rate === null || prices === null ? null : (1 + rate) / prices - 1
  return <Card title={`Hesaplar, ${monthName(last.month)}`}><div className="table-wrap" tabIndex={0} role="group" aria-label="Hesap hesap kâr"><table className="table">
    <thead><tr><th>Hesap</th><th className="n">Değer</th><th className="n">TL payı</th><th className="n">Döviz payı</th><th className="n">Bu ay</th><th className="n">Bu ay,<br />enflasyon düşünce</th><th className="n">Yıl başından beri</th><th className="n">Yıl başından beri,<br />enflasyon düşünce</th></tr></thead>
    <tbody>{list.map(({ account: a, ...g }) => {
      const monthReal = real(g.monthRate, month)
      return <tr key={a.id}><td style={{ minWidth: 120 }}><strong>{a.name}</strong><small>{a.assetClass}</small></td><td className="n"><Money value={g.close} /></td><td className="n">{share(a.tlShare, 0)}</td><td className="n">{share(a.tlShare === null ? null : 1 - a.tlShare)}</td>
        <td className="n"><Money value={g.month} signed /><small><Rate value={g.monthRate} /></small></td><td className="n">{monthReal === null ? '–' : <><Money value={monthReal * g.monthBase} signed /><small><Rate value={monthReal} /></small></>}</td>
        <td className="n"><Money value={g.year} signed /><small><Rate value={g.yearRate} /></small></td><td className="n"><Rate value={real(g.yearRate, year)} /></td></tr>
    })}</tbody></table></div>
    <p className="field-hint">Enflasyon düşünce kalan, paranın alım gücünün ne kadar arttığıdır.{month !== null && ` ${monthName(last.month)} ayında ${unit === 'TRY' ? 'Türkiye’de fiyatlar' : 'ABD’de fiyatlar'} ${percent(month - 1, 2)} değişti${year === null ? '' : `, yıl başından beri ${percent(year - 1)}`}.${month < 1 ? ' Fiyatlar düştüğü ay, enflasyon düşülmüş kazanç kazancın kendisinden büyük çıkar: aynı parayla daha çok şey alınır.' : ''}`}{month === null && ' Son ayın enflasyonu henüz yayınlanmadı; o sütunlar yayınlanınca dolar.'} Altın gibi emtia, TL’ye bağlı değilse döviz payında görünür.</p></Card>
}

const VIEWS = [['rate', 'Getiri'], ['result', 'Kâr'], ['close', 'Değer']] as const
/** Sınıfların ayları yan yana ve aylık kârın sınıflara dağılımı. */
export function ClassMonthsCard({ results }: { results: MonthResult[] }) {
  const { accounts, unit } = useData()
  const [view, setView] = useState<'rate' | 'result' | 'close'>('rate')
  const from = splitFrom(results, accounts), split = results.filter(r => !from || r.month >= from), period = usePeriod(split.map(r => r.month))
  const list = split.filter(r => period.shows(r.month)), { months, rows } = classMonths(list, accounts, list.length)
  if (!rows.length) return null
  const top = rows.slice(0, rows.length > 5 ? 4 : 5), rest = rows.slice(top.length), names = [...top.map(r => r.assetClass), ...rest.length ? ['Ötekiler'] : []]
  const peak = Math.max(1, ...rows.flatMap(r => r.cells.map(c => Math.abs(c?.result ?? 0))))
  return <Card title="Sınıflar ay ay">
    <div className="controls spaced"><div className="segmented" role="group" aria-label="Tabloda gösterilen">{VIEWS.map(([k, label]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}>{label}</button>)}</div>{period.picker}</div>
    <Matrix label="Sınıfların ayları" corner="Sınıf" columns={months.map(m => ({ text: shortMonth(m) }))}
      rows={rows.map(r => ({ text: r.assetClass, cells: r.cells.map(c => ({
        text: !c || view === 'rate' && c.rate === null ? '–' : view === 'rate' ? share(c.rate!, 1) : compact(view === 'close' ? c.close : c.result),
        tone: !c || view === 'close' ? 0 : view === 'rate' ? (c.rate ?? 0) * 10 : c.result / peak,
      })) }))} />
    <h3 className="section-title" style={{ marginTop: 'var(--space-5)' }}>Aylık kâr hangi sınıftan geldi?</h3>
    <StackChart label="Sınıfların aylık kârı" names={names} format={compact} columns={months.map((m, i) => {
      const parts = [...top.map(r => r.cells[i]?.result ?? 0), ...rest.length ? [rest.reduce((s, r) => s + (r.cells[i]?.result ?? 0), 0)] : []]
      return { label: shortMonth(m), parts, tip: <><strong>{signedAmount(parts.reduce((a, b) => a + b, 0), unit)}</strong>{names.map((n, k) => parts[k] ? <span key={n}>{n} {signedAmount(parts[k]!, unit)}<br /></span> : null)}{monthName(m)}</> }
    })} />
    {from && from > results[0]!.month && <p className="field-hint">Hesapların {monthName(from)} ayından beri ayrı ayrı yazılı. Daha önceki ayların kaydında yalnız portföyün toplamı var; hangi sınıfta ne kadar olduğu yazmadığı için o aylar sınıflara bölünemez.</p>}
  </Card>
}

/** Portföy ve mülkten kalan kredi borcu düşülünce ne kalıyor? */
export function NetWorthCard({ last }: { last: MonthResult }) {
  const { loans, unit, closeRate } = useData()
  const owed = loans.reduce((s, l) => l.month > last.month || l.closed && l.closed <= last.month ? s : s + balanceAfter(l.principal, l.monthlyRate, l.months, Math.min(l.months, Math.max(0, monthsBetween(l.month, last.month)))), 0)
  const debt = unit === 'TRY' ? owed : closeRate ? owed / closeRate : null
  if (!last.property && !owed) return null
  return <Card title={`Borç düşünce kalan, ${monthName(last.month)}`}><div className="table-wrap"><table className="table"><tbody>
    <tr><td><strong>Portföy</strong></td><td className="n"><Money value={last.close} /></td></tr>
    {last.property !== 0 && <tr><td><strong>Mülk</strong></td><td className="n"><Money value={last.property} /></td></tr>}
    {owed > 0 && <tr><td><strong>Kalan kredi borcu</strong><small>Kredi sayfasındaki krediler</small></td><td className="n">{debt === null ? '–' : <Money value={-debt} signed />}</td></tr>}
    <tr><td><strong>Net varlık</strong></td><td className="n"><strong>{debt === null ? '–' : amount(last.close + last.property - debt, unit)}</strong></td></tr>
  </tbody></table></div></Card>
}

const KEY = 'activeClasses'
/** Hangi sınıfları kendin yönettiğini seçersin; gerisi kendi hâline bıraktığın paradır. Seçim bu cihazda kalır. */
export function ActiveCard({ groups }: { groups: Array<{ assetClass: string; close: number; share: number | null }> }) {
  const { meta, unit } = useData()
  const list = groups.filter(g => g.share !== null && g.close > 0), saved = meta.get(KEY)
  if (list.length < 2) return null
  const active = Array.isArray(saved) ? saved.filter((v): v is string => typeof v === 'string') : [], total = list.reduce((s, g) => s + g.close, 0)
  const own = list.filter(g => active.includes(g.assetClass)).reduce((s, g) => s + g.close, 0)
  return <Card title="Aktif ve pasif para">
    <div className="controls spaced" role="group" aria-label="Aktif yönettiğin sınıflar">{list.map(g => <button key={g.assetClass} type="button" className="chip" aria-pressed={active.includes(g.assetClass)}
      onClick={() => void setMeta(KEY, active.includes(g.assetClass) ? active.filter(a => a !== g.assetClass) : [...active, g.assetClass])}>{g.assetClass}</button>)}</div>
    {own > 0 && <ShareBars full={1} items={[['Aktif', own], ['Pasif', total - own]].map(([label, v]) => ({ label: label as string, share: (v as number) / total, text: `${share((v as number) / total, 1)} · ${amount(v as number, unit)}` }))} />}
    <p className="field-hint">Para ekleyip yönettiğin sınıflara dokun; kalanlar pasif sayılır. Seçim bu cihazda kalır.</p></Card>
}
