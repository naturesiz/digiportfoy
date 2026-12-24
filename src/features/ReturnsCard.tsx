import { monthName } from '../app/data'
import { Card, Rate } from '../components/ui'
import type { CpiLookup } from '../engine/cpi'
import type { MonthResult } from '../engine/months'
import { percent } from '../engine/numbers'
import { lastTwelve, performance, type Performance } from '../engine/performance'

const ROWS: Array<[string, string, (p: Performance) => number | null]> = [
  ['Toplam getiri', 'Katkılar hariç', p => p.total],
  ['Yıllık ortalama', 'Aynı getirinin bir yıla düşen payı', p => p.annual],
  ['Paranın yıllık getirisi', 'XIRR; paranın ne zaman girdiğini de sayar', p => p.xirr],
  ['Enflasyon düşülmüş getiri', '', p => p.real?.total ?? null],
  ['Enflasyon düşülmüş XIRR', 'Yıllık', p => p.real?.xirr ?? null],
]

export function ReturnsCard({ results, cpi, place }: { results: MonthResult[]; cpi: CpiLookup; /** Enflasyonun adı: ABD ya da Türkiye. */ place: string }) {
  const year = results.at(-1)!.month.slice(0, 4)
  const twelve = lastTwelve(results)
  const periods = [
    ...twelve ? [['Son 12 ay', twelve] as const] : [],
    [year, results.filter(r => r.month.startsWith(year))] as const,
    ...results[0]!.month.startsWith(year) ? [] : [['Baştan beri', results] as const],
  ].flatMap(([label, list]) => { const p = performance(list, cpi); return p ? [{ label, p }] : [] })
  const whole = periods.at(-1)!.p, real = whole.real
  const notes = [
    periods.some(({ p }) => p.months < 12) && '12 aydan kısa dönem yıllık orana çevrilmez.',
    whole.total === null && 'Arada eksik ay olduğu için bazı oranlar hesaplanamıyor.',
    real && real.to !== whole.to && `Enflasyon verisi ${monthName(real.to)} ayına kadar; düşülmüş oranlar o aya kadardır.`,
    real && `${monthName(whole.from)} başından beri ${place} enflasyonu ${percent(real.inflation)}.`,
    real?.estimated.length && `${real.estimated.map(monthName).join(', ')} enflasyonu yayınlanmadı; komşu aylardan ara değer alındı.`,
  ].filter(Boolean)
  return <Card title="Getiri"><div className="table-wrap"><table className="table">
    <thead><tr><th />{periods.map(({ label }) => <th key={label} className="n">{label}</th>)}</tr></thead>
    <tbody>{ROWS.map(([label, hint, value]) => <tr key={label}><td><strong>{label}</strong><small>{hint || `${place} enflasyonuna göre`}</small></td>
      {periods.map(({ label: period, p }) => <td key={period} className="n"><Rate value={value(p)} /></td>)}</tr>)}</tbody>
  </table></div><p className="field-hint">{notes.join(' ')}</p></Card>
}
