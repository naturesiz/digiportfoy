import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'

export interface Point { label: string; value: number; tip: ReactNode }

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  useEffect(() => {
    const o = new ResizeObserver(([e]) => { if (e) setWidth(Math.max(200, e.contentRect.width)) })
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  return [ref, width] as const
}

function ticks(min: number, max: number, count = 4) {
  const span = max - min || 1
  const raw = span / count, power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(s => s >= raw)!
  const list: number[] = []
  for (let v = Math.floor(min / step) * step; v < max + step * 0.999; v += step) list.push(Math.abs(v) < step / 1e6 ? 0 : v)
  return list
}

export interface Line { name: string; values: Array<number | null> }
/** İki çizgi arası, örneğin olası sonuçların %90'ı. */
export interface Band { name: string; low: number[]; high: number[] }
export interface Mark { index: number; label: string }
interface ChartProps {
  points: Point[]; kind: 'line' | 'bars'; label: string; format: (v: number) => string; height?: number; range?: [number, number]
  /** Karşılaştırma çizgileri; renkle değil çizgi biçimiyle ayrılır. `name` ana çizginin adıdır. */
  others?: Line[]; name?: string
  /** Geniş olandan dar olana. */
  bands?: Band[]
  /** Dikey çizgiyle işaretlenen olaylar. */
  marks?: Mark[]
  /** Kazanç ve kayıp anlatmayan sütunlar tek renktir. */
  neutral?: boolean
}
const DASHES = ['6 4', '1.5 4']
const BANDS = [0.14, 0.2]

/** Zaman grafiği: çizgi ya da sıfırdan iki yana sütun. Dokunma, fare ve ok tuşlarıyla okunur. */
export function TimeChart({ points, kind, label, format, height = 220, range, others = [], name, bands = [], marks = [], neutral }: ChartProps) {
  const [ref, width] = useWidth()
  const [active, setActive] = useState<number | null>(null)
  if (!points.length) return null
  const values = [...points.map(p => p.value), ...others.flatMap(o => o.values.filter(v => v !== null)), ...bands.flatMap(b => [...b.low, ...b.high])]
  const low = Math.min(...values), high = Math.max(...values)
  const pad = kind === 'line' ? (high - low || Math.abs(high) || 1) * 0.08 : 0
  const scale = range ? ticks(...range) : ticks(kind === 'bars' ? Math.min(0, low) : low >= 0 ? Math.max(0, low - pad) : low - pad, kind === 'bars' ? Math.max(0, high) : high + pad)
  const min = scale[0]!, max = scale.at(-1)!
  const left = 52, bottom = 22, top = 8, right = 8
  const slot = (width - left - right) / points.length
  const x = (i: number) => left + slot * (i + 0.5)
  const y = (v: number) => top + (max - v) / (max - min || 1) * (height - top - bottom)
  const every = Math.ceil(56 / slot)
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    setActive(Math.min(points.length - 1, Math.max(0, Math.floor((e.clientX - box.left - left) / slot))))
  }
  const keys = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!step) return
    e.preventDefault()
    setActive(i => Math.min(points.length - 1, Math.max(0, (i ?? points.length - (step < 0 ? 0 : 1)) + step)))
  }
  const line = (list: Array<number | null>) => list.map((v, i) => v === null ? '' : `${(list[i - 1] ?? null) === null ? 'M' : 'L'}${x(i)} ${y(v)}`).join('')
  const path = line(points.map(p => p.value))
  const bar = Math.min(24, Math.max(2, slot - 2))
  const point = active === null ? undefined : points[active]
  return (
    <div ref={ref} className="chart" role="group" aria-label={label} tabIndex={0} onKeyDown={keys} onPointerMove={pick} onPointerDown={pick}
      onPointerLeave={e => { if (e.pointerType === 'mouse') setActive(null) }} onBlur={() => setActive(null)}>
      <svg width={width} height={height} aria-hidden>
        {scale.map(v => <g key={v}>
          <line x1={left} x2={width - right} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--c-border-strong)' : 'var(--c-border)'} />
          <text x={left - 8} y={y(v) + 4} textAnchor="end">{format(v)}</text>
        </g>)}
        {points.map((p, i) => (points.length - 1 - i) % every === 0 && <text key={i} x={x(i)} y={height - 4} textAnchor="middle">{p.label}</text>)}
        {kind === 'line' ? <>
          {bands.length ? bands.map((b, k) => <path key={b.name} d={`${line(b.high)}${b.low.map((_, i) => b.low.length - 1 - i).map(i => `L${x(i)} ${y(b.low[i]!)}`).join('')}Z`} fill="var(--c-info)" opacity={BANDS[k]} />)
            : <path d={`${path}L${x(points.length - 1)} ${y(min)}L${x(0)} ${y(min)}Z`} fill="var(--c-info)" opacity={0.1} />}
          {marks.map(m => { const end = x(m.index) > width / 2
            return <g key={m.label}><line x1={x(m.index)} x2={x(m.index)} y1={top} y2={height - bottom} stroke="var(--c-text-3)" strokeDasharray="2 3" />
              <text x={x(m.index) + (end ? -5 : 5)} y={top + 9} textAnchor={end ? 'end' : 'start'}>{m.label}</text></g> })}
          {point && <line x1={x(active!)} x2={x(active!)} y1={top} y2={height - bottom} stroke="var(--c-border-strong)" />}
          {others.map((o, i) => <path key={o.name} d={line(o.values)} fill="none" stroke="var(--c-text-2)" strokeWidth={1.75} strokeDasharray={DASHES[i]} strokeLinecap="round" />)}
          <path d={path} fill="none" stroke="var(--c-info)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(active ?? points.length - 1)} cy={y((point ?? points.at(-1)!).value)} r={4.5} fill="var(--c-info)" stroke="var(--c-surface)" strokeWidth={2} />
        </> : points.map((p, i) => {
          const h = Math.abs(y(p.value) - y(0)), r = Math.min(4, h, bar / 2), x0 = x(i) - bar / 2, s = p.value >= 0 ? -1 : 1
          return <path key={i} opacity={active === null || active === i ? 1 : 0.45} fill={neutral ? 'var(--c-info)' : p.value >= 0 ? 'var(--c-success)' : 'var(--c-danger)'}
            d={`M${x0} ${y(0)}v${s * (h - r)}q0 ${s * r} ${r} ${s * r}h${bar - 2 * r}q${r} 0 ${r} ${-s * r}v${-s * (h - r)}z`} />
        })}
      </svg>
      {point && <div className="chart-tip" aria-live="polite" style={x(active!) > width / 2 ? { right: width - x(active!) + 12 } : { left: x(active!) + 12 }}>{point.tip}</div>}
      {others.length + bands.length > 0 && <div className="legend">{[name, ...others.map(o => o.name)].map((n, i) => <span key={n}>
        <svg width={26} height={8} aria-hidden><line x1={1} x2={25} y1={4} y2={4} stroke={i ? 'var(--c-text-2)' : 'var(--c-info)'} strokeWidth={2} strokeDasharray={i ? DASHES[i - 1] : undefined} strokeLinecap="round" /></svg>{n}</span>)}
        {bands.map((b, k) => <span key={b.name}><svg width={18} height={12} aria-hidden><rect width={18} height={12} rx={3} fill="var(--c-info)" opacity={k ? 0.34 : 0.14} /></svg>{b.name}</span>)}</div>}
    </div>
  )
}

/** Sonucu renk tonuyla da gösteren tablo. `tone` −1 kötü, 1 iyi; sayı her zaman yazar. */
export function Matrix({ label, corner, columns, rows }: {
  label: string; corner: string; columns: Array<{ text: string; current?: boolean }>
  rows: Array<{ text: string; current?: boolean; cells: Array<{ text: string; tone: number }> }>
}) {
  return <div className="table-wrap"><table className="matrix" aria-label={label}>
    <thead><tr><th scope="col">{corner}</th>{columns.map(c => <th key={c.text} scope="col" aria-current={c.current || undefined}>{c.text}</th>)}</tr></thead>
    <tbody>{rows.map(r => <tr key={r.text}><th scope="row" aria-current={r.current || undefined}>{r.text}</th>{r.cells.map((c, i) => {
      const t = Math.max(-1, Math.min(1, c.tone))
      return <td key={columns[i]!.text} className={r.current && columns[i]!.current ? 'current' : undefined}
        style={{ background: `color-mix(in srgb, var(--c-${t < 0 ? 'danger' : 'success'}) ${Math.round(6 + Math.abs(t) * 30)}%, var(--c-surface))` }}>{c.text}</td>
    })}</tr>)}</tbody>
  </table></div>
}

/** `full` verilmezse en büyük pay tam boy çizilir. */
export function ShareBars({ items, full }: { items: Array<{ label: string; share: number; text: string }>; full?: number }) {
  const max = full ?? Math.max(...items.map(i => i.share), 0.0001)
  return <div>{items.map(i => (
    <div className="bar-row" key={i.label}><span>{i.label}</span><span><i style={{ width: `${i.share / max * 100}%` }} /></span><span className="num">{i.text}</span></div>
  ))}</div>
}
