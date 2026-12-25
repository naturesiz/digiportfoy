import { useState } from 'react'

/** Aylık grafiklerin ortak dönem seçimi: son 12 ay, yıl yıl ya da hepsi. Bir yıldan kısa geçmişte seçenek çıkmaz. */
export function usePeriod(months: readonly string[], start: '12' | 'all' = '12') {
  const [span, setSpan] = useState<string>(start)
  const years = [...new Set(months.map(m => m.slice(0, 4)))].sort().reverse(), long = months.length > 12
  const first = [...months].sort().at(-12) ?? '', now = !long ? 'all' : span === '12' || span === 'all' || years.includes(span) ? span : start
  const shows = (month: string) => now === 'all' || (now === '12' ? month >= first : month.startsWith(now))
  const options: Array<[string, string]> = [['12', 'Son 12 ay'], ...years.map((y): [string, string] => [y, y]), ['all', 'Hepsi']]
  const picker = long && <div className="segmented" role="group" aria-label="Dönem">{options.map(([key, label]) => <button key={key} type="button" aria-pressed={now === key} onClick={() => setSpan(key)}>{label}</button>)}</div>
  return { shows, picker, span: now }
}
