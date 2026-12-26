import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ticks, toneColor, useWidth } from './scale'

/** `value` yalnız sondaki noktalarda boş olabilir: gerçek veri orada bitmiş, karşılaştırma çizgisi sürüyordur. */
export interface Point { label: string; value: number | null; tip: ReactNode }

/** `color` yalnız kendi rengi olan şeye verilir (altın sarısı); çizgi biçimi yine ayırır. */
export interface Line { name: string; values: Array<number | null>; color?: string }
/** İki çizgi arası, örneğin olası sonuçların %90'ı. */
export interface Band { name: string; low: number[]; high: number[] }
export interface Mark { index: number; label: string }
interface ChartProps {
  points: Point[]; kind: 'line' | 'bars'; label: string; format: (v: number) => string; height?: number; range?: [number, number]
  /** Karşılaştırma çizgileri; renkle değil çizgi biçimiyle ayrılır, adına dokununca gizlenir. `name` ana çizginin adıdır. */
  others?: Line[]; name?: string
  /** Geniş olandan dar olana. */
  bands?: Band[]
  /** Dikey çizgiyle işaretlenen olaylar. */
  marks?: Mark[]
  /** Kazanç ve kayıp anlatmayan sütunlar tek renktir. */
  neutral?: boolean
}
const DASHES = ['6 4', '1.5 4', '10 4 2 4']
const BANDS = [0.14, 0.2]

/** Zaman grafiği: çizgi ya da sıfırdan iki yana sütun. Dokunma, fare ve ok tuşlarıyla okunur. */
export function TimeChart({ points, kind, label, format, height = 220, range, others = [], name, bands = [], marks = [], neutral }: ChartProps) {
  const [ref, width] = useWidth()
  const [off, setOff] = useState<readonly string[]>([])
  const [active, setActive] = useState<number | null>(null)
  if (!points.length) return null
  const drawn = others.map((o, i) => ({ ...o, dash: DASHES[i] })).filter(o => !off.includes(o.name)), known = points.findLastIndex(p => p.value !== null)
  const values = [...points.flatMap(p => p.value ?? []), ...drawn.flatMap(o => o.values.filter(v => v !== null)), ...bands.flatMap(b => [...b.low, ...b.high])]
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
            : <path d={`${path}L${x(known)} ${y(max <= 0 ? max : min)}L${x(0)} ${y(max <= 0 ? max : min)}Z`} fill="var(--c-info)" opacity={0.1} />}
          {marks.map((m, k) => { const end = x(m.index) > width / 2, low = marks.slice(0, k).filter(o => Math.abs(x(o.index) - x(m.index)) < 150).length
            return <g key={m.label}><line x1={x(m.index)} x2={x(m.index)} y1={top} y2={height - bottom} stroke="var(--c-text-3)" strokeDasharray="2 3" />
              <text x={x(m.index) + (end ? -5 : 5)} y={top + 9 + low * 14} textAnchor={end ? 'end' : 'start'}>{m.label}</text></g> })}
          {point && <line x1={x(active!)} x2={x(active!)} y1={top} y2={height - bottom} stroke="var(--c-border-strong)" />}
          {drawn.map(o => <path key={o.name} d={line(o.values)} fill="none" stroke={o.color ?? 'var(--c-text-2)'} strokeWidth={o.color ? 2.25 : 1.75} strokeDasharray={o.dash} strokeLinecap="round" />)}
          <path d={path} fill="none" stroke="var(--c-info)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {known >= 0 && <circle cx={x(Math.min(active ?? known, known))} cy={y(points[Math.min(active ?? known, known)]!.value ?? 0)} r={4.5} fill="var(--c-info)" stroke="var(--c-surface)" strokeWidth={2} />}
        </> : <>{points.map((p, i) => {
          if (p.value === null) return null
          const h = Math.abs(y(p.value) - y(0)), r = Math.min(4, h, bar / 2), x0 = x(i) - bar / 2, s = p.value >= 0 ? -1 : 1
          return <path key={i} opacity={active === null || active === i ? 1 : 0.45} fill={neutral ? 'var(--c-info)' : p.value >= 0 ? 'var(--c-success)' : 'var(--c-danger)'}
            d={`M${x0} ${y(0)}v${s * (h - r)}q0 ${s * r} ${r} ${s * r}h${bar - 2 * r}q${r} 0 ${r} ${-s * r}v${-s * (h - r)}z`} />
        })}{drawn.map(o => <path key={o.name} d={line(o.values)} fill="none" stroke="var(--c-text)" strokeWidth={1.75} strokeDasharray={o.dash} strokeLinecap="round" />)}</>}
      </svg>
      {point && <div className="chart-tip" aria-live="polite" style={x(active!) > width / 2 ? { right: width - x(active!) + 12 } : { left: x(active!) + 12 }}>{point.tip}</div>}
      {others.length + bands.length > 0 && <div className="legend">
        {name && <span><Swatch />{name}</span>}
        {others.map((o, i) => <button key={o.name} type="button" aria-pressed={!off.includes(o.name)} title={off.includes(o.name) ? 'Göster' : 'Gizle'} onClick={() => setOff(l => l.includes(o.name) ? l.filter(n => n !== o.name) : [...l, o.name])}><Swatch dash={DASHES[i]} color={o.color ?? 'var(--c-text-2)'} />{o.name}</button>)}
        {bands.map((b, k) => <span key={b.name}><svg width={18} height={12} aria-hidden><rect width={18} height={12} rx={3} fill="var(--c-info)" opacity={k ? 0.34 : 0.14} /></svg>{b.name}</span>)}</div>}
    </div>
  )
}

const Swatch = ({ dash, color = 'var(--c-info)' }: { dash?: string; color?: string }) =>
  <svg width={26} height={8} aria-hidden><line x1={1} x2={25} y1={4} y2={4} stroke={color} strokeWidth={2} strokeDasharray={dash} strokeLinecap="round" /></svg>

/** Sonucu renk tonuyla da gösteren tablo. `tone` −1 kötü, 1 iyi; sayı her zaman yazar. */
export function Matrix({ label, corner, columns, rows }: {
  label: string; corner: string; columns: Array<{ text: string; current?: boolean }>
  rows: Array<{ text: string; current?: boolean; cells: Array<{ text: string; tone: number }> }>
}) {
  return <div className="table-wrap"><table className="matrix" aria-label={label}>
    <thead><tr><th scope="col">{corner}</th>{columns.map(c => <th key={c.text} scope="col" aria-current={c.current || undefined}>{c.text}</th>)}</tr></thead>
    <tbody>{rows.map((r, k) => <tr key={k}><th scope="row" aria-current={r.current || undefined}>{r.text}</th>{r.cells.map((c, i) =>
      <td key={columns[i]!.text} className={r.current && columns[i]!.current ? 'current' : undefined}
        style={c.text === '–' ? undefined : { background: toneColor(c.tone) }}>{c.text}</td>
    )}</tr>)}</tbody>
  </table></div>
}

/** `full` verilmezse en büyük pay tam boy çizilir. */
export function ShareBars({ items, full }: { items: Array<{ label: string; share: number; text: string }>; full?: number }) {
  const max = full ?? Math.max(...items.map(i => i.share), 0.0001)
  return <div>{items.map(i => (
    <div className="bar-row" key={i.label}><span>{i.label}</span><span><i style={{ width: `${i.share / max * 100}%` }} /></span><span className="num">{i.text}</span></div>
  ))}</div>
}

/** Her satırda aynı ölçekte iki çubuk: üstte ilk, altta ikinci ölçü. */
export function PairBars({ items, names, format }: { items: Array<{ label: string; values: [number, number] }>; names: [string, string]; format: (v: number) => string }) {
  const max = Math.max(...items.flatMap(i => i.values.map(Math.abs)), 0.0001)
  return <div className="pairs"><div className="legend">{names.map((n, k) => <span key={n}><i className="swatch" style={{ background: `var(--c-cat-${k + 1})` }} />{n}</span>)}</div>
    {items.map(i => <div className="pair" key={i.label}><strong>{i.label}</strong><div>{i.values.map((v, k) => <div key={k}><span><i style={{ width: `${Math.max(0, v) / max * 100}%`, background: `var(--c-cat-${k + 1})` }} /></span><span className="num">{format(v)}</span></div>)}</div></div>)}</div>
}
