import { useState } from 'react'
import { useData } from '../app/data'
import { Card, Field, Money, Notice, NumberInput, Stat } from '../components/ui'
import { setMeta } from '../db/repo'
import type { MonthResult } from '../engine/months'
import { parseInput, plain } from '../engine/numbers'

const KEY = 'weekHours'
/** Yatırımın kazancı ve maaş, çalışılan saate bölünür. Bir yıl 52 haftadır. */
export function HourCard({ results }: { results: MonthResult[] }) {
  const { meta } = useData(), saved = meta.get(KEY), [text, setText] = useState(typeof saved === 'number' ? plain(saved, 1) : '45')
  const list = results.slice(-12), hours = parseInput(text), ok = hours !== null && hours > 0 && hours <= 168
  if (list.length < 12) return null
  const worked = ok ? hours * 52 : 0, gain = list.reduce((s, r) => s + r.result, 0), salary = list.every(r => r.record.salary !== null) ? list.reduce((s, r) => s + r.record.salary!, 0) : null
  return <Card title="Saat başına ne kazandın?">
    <div className="form-grid spaced wide"><Field label="Haftada çalıştığın saat">{id => <NumberInput id={id} value={text} onChange={v => { setText(v); const n = parseInput(v); if (n !== null && n > 0 && n <= 168) void setMeta(KEY, n) }} />}</Field></div>
    {ok ? <div className="grid grid-2">
      <Stat label="Yatırımların" hint="Son 12 ayın yatırım getirisi ÷ çalışılan saat"><Money value={gain / worked} signed /></Stat>
      <Stat label="Maaşın" hint={salary === null ? 'Son 12 ayın bazılarında maaş yazılmamış' : gain > 0 && salary > 0 ? `Yatırımların, maaşının %${plain(gain / salary * 100, 0)} kadarını kazandırdı` : 'Son 12 ayın maaşı ÷ çalışılan saat'}><Money value={salary === null ? null : salary / worked} /></Stat>
    </div> : <Notice kind="error">1 ile 168 arasında bir saat yaz.</Notice>}
  </Card>
}
