import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { FlowNode } from '../engine/cashflow'
import type { Step } from '../engine/history'
import { ticks, useWidth } from './scale'

const COLOR = { info: 'var(--c-info)', success: 'var(--c-success)', danger: 'var(--c-danger)', neutral: 'var(--c-text-3)' }

/** Para akışı: solda gelenler, ortada toplam, sağda gidenler. Şeritlerin kalınlığı tutarla orantılıdır. */
export function FlowChart({ sources, uses, total, label, format }: { sources: FlowNode[]; uses: FlowNode[]; total: number; label: string; format: (v: number) => string }) {
  const [ref, width] = useWidth()
  if (total <= 0) return null
  const tall = 190, bar = 8, slot = 38, middle = width / 2
  // Küçük tutarların yazısı üst üste binmesin diye her kalem en az bir satırlık yer kaplar.
  const place = (nodes: FlowNode[]) => { let y = 0; return nodes.map(n => { const size = n.value / total * tall, room = Math.max(size, slot), at = y + (room - size) / 2; y += room + 6; return { ...n, size, at } }) }
  const left = place(sources), right = place(uses)
  const end = (list: typeof left) => list.length ? Math.max(...list.map((n, i) => n.at + n.size + (i === list.length - 1 && n.size < slot ? (slot - n.size) / 2 : 0))) : 0
  const height = Math.max(end(left), end(right), tall) + 4, top = (height - tall) / 2
  const ribbon = (x0: number, a: number, x1: number, b: number, size: number) => { const m = (x0 + x1) / 2
    return `M${x0} ${a}C${m} ${a} ${m} ${b} ${x1} ${b}v${size}C${m} ${b + size} ${m} ${a + size} ${x0} ${a + size}Z` }
  const side = (list: typeof left, isLeft: boolean) => { let y = top
    return list.map(n => { const to = y; y += n.size
      const text = n.at + n.size / 2, x = isLeft ? bar + 8 : width - bar - 8
      return <g key={n.label}>
        <path d={isLeft ? ribbon(bar, n.at, middle - bar / 2, to, n.size) : ribbon(middle + bar / 2, to, width - bar, n.at, n.size)} fill={COLOR[n.tone]} opacity={0.16} />
        <rect x={isLeft ? 0 : width - bar} y={n.at} width={bar} height={Math.max(n.size, 2)} rx={2} fill={COLOR[n.tone]} />
        <text className="flow-name" x={x} y={text - 3} textAnchor={isLeft ? 'start' : 'end'}>{n.label}</text>
        <text className="flow-value" x={x} y={text + 13} textAnchor={isLeft ? 'start' : 'end'}>{format(n.value)} · {Math.round(n.value / total * 100)}%</text>
      </g> }) }
  return <div ref={ref} className="chart"><svg width={width} height={height} role="img" aria-label={`${label}. Gelen: ${sources.map(n => `${n.label} ${format(n.value)}`).join(', ')}. Giden: ${uses.map(n => `${n.label} ${format(n.value)}`).join(', ')}.`}>
    {side(left, true)}{side(right, false)}
    <rect x={middle - bar / 2} y={top} width={bar} height={tall} rx={2} fill="var(--c-text)" />
  </svg></div>
}

/** Başlangıçtan bitişe basamaklar. Çubuklar değişimi gösterir; ölçek yalnız değişimin olduğu aralıktır. */
export function StepChart({ steps, format }: { steps: Step[]; format: (v: number, signed: boolean) => string }) {
  const rows: Array<Step & { from: number; to: number }> = []
  for (const s of steps) { const from = s.kind === 'total' ? s.value : rows.at(-1)?.to ?? 0; rows.push({ ...s, from, to: s.kind === 'total' ? s.value : from + s.value }) }
  const low = Math.min(...rows.map(r => Math.min(r.from, r.to))), span = Math.max(...rows.map(r => Math.max(r.from, r.to))) - low || 1
  const at = (v: number) => (v - low) / span * 100
  return <div className="steps">{rows.map(r => <div key={r.label} className={'step' + (r.kind === 'total' ? ' step-total' : '')}>
    <span>{r.label}</span>
    <span className="step-track">{r.kind === 'total' ? <i className="step-mark" style={{ left: `${at(r.to)}%` }} />
      : <i style={{ left: `${at(Math.min(r.from, r.to))}%`, width: `${Math.abs(r.value) / span * 100}%`, background: r.kind === 'flow' ? COLOR.info : r.value >= 0 ? COLOR.success : COLOR.danger }} />}</span>
    <span className={'num' + (r.kind === 'result' ? r.value >= 0 ? ' up' : ' down' : '')}>{format(r.value, r.kind !== 'total')}</span></div>)}</div>
}

export interface Dot { x: number; y: number; tip: ReactNode; strong?: boolean }
/** İki ölçünün birlikte gidişi. Dokununca ya da ok tuşlarıyla en yakın nokta okunur. */
export function ScatterChart({ dots, label, range, xName, yName, format }: { dots: Dot[]; label: string; range: [number, number]; xName: string; yName: string; format: (v: number) => string }) {
  const [ref, width] = useWidth()
  const [active, setActive] = useState<number | null>(null)
  if (!dots.length) return null
  const height = 240, left = 44, right = 12, top = 20, bottom = 36
  const scale = ticks(Math.min(0, ...dots.map(d => d.y)), Math.max(0, ...dots.map(d => d.y))), min = scale[0]!, max = scale.at(-1)!, across = Array.from({ length: 6 }, (_, i) => range[0] + (range[1] - range[0]) * i / 5)
  const x = (v: number) => left + (v - range[0]) / (range[1] - range[0]) * (width - left - right), y = (v: number) => top + (max - v) / (max - min || 1) * (height - top - bottom)
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top
    const away = dots.map(d => (x(d.x) - px) ** 2 + (y(d.y) - py) ** 2), best = away.indexOf(Math.min(...away))
    setActive(away[best]! < 40 ** 2 ? best : null)
  }
  const keys = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!step) return
    e.preventDefault(); setActive(i => Math.min(dots.length - 1, Math.max(0, (i ?? (step < 0 ? dots.length : -1)) + step)))
  }
  const dot = active === null ? undefined : dots[active]
  return <div ref={ref} className="chart" role="group" aria-label={label} tabIndex={0} onKeyDown={keys} onPointerMove={pick} onPointerDown={pick}
    onPointerLeave={e => { if (e.pointerType === 'mouse') setActive(null) }} onBlur={() => setActive(null)}>
    <svg width={width} height={height} aria-hidden>
      {scale.map(v => <g key={v}><line x1={left} x2={width - right} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--c-border-strong)' : 'var(--c-border)'} /><text x={left - 8} y={y(v) + 4} textAnchor="end">{format(v)}</text></g>)}
      {across.map(v => <text key={v} x={x(v)} y={height - 20} textAnchor="middle">{format(v)}</text>)}
      <text x={left} y={9}>{yName}</text><text x={width - right} y={height - 4} textAnchor="end">{xName}</text>
      {dots.map((d, i) => <circle key={i} cx={x(d.x)} cy={y(d.y)} r={active === i ? 7 : d.strong ? 6 : 4.5} fill={d.strong ? 'var(--c-text)' : 'var(--c-info)'} opacity={active === null || active === i ? 1 : 0.4} stroke="var(--c-surface)" strokeWidth={2} />)}
    </svg>
    {dot && <div className="chart-tip" aria-live="polite" style={{ top: Math.max(0, y(dot.y) - 24), ...x(dot.x) > width / 2 ? { right: width - x(dot.x) + 12 } : { left: x(dot.x) + 12 } }}>{dot.tip}</div>}
  </div>
}

export interface Stack { label: string; parts: number[]; tip: ReactNode }
/** Parçaları üst üste yığılan sütunlar; artılar sıfırın üstünde, eksiler altında. `colors` renk değişkeni adlarıdır. */
export function StackChart({ columns, names, colors, label, format, height = 220 }: { columns: Stack[]; names: string[]; colors?: string[]; label: string; format: (v: number) => string; height?: number }) {
  const [ref, width] = useWidth()
  const [active, setActive] = useState<number | null>(null)
  const sum = (c: Stack, sign: 1 | -1) => c.parts.reduce((s, v) => v * sign > 0 ? s + v : s, 0)
  const scale = ticks(Math.min(0, ...columns.map(c => sum(c, -1))), Math.max(0, ...columns.map(c => sum(c, 1)))), min = scale[0]!, max = scale.at(-1)!
  const left = 52, bottom = 22, top = 8, right = 8, slot = (width - left - right) / Math.max(1, columns.length), bar = Math.min(28, Math.max(3, slot - 3))
  const x = (i: number) => left + slot * (i + 0.5), y = (v: number) => top + (max - v) / (max - min || 1) * (height - top - bottom), every = Math.ceil(56 / slot)
  const paint = (k: number) => `var(--c-${colors?.[k] ?? 'cat-' + (k + 1)})`, point = active === null ? undefined : columns[active]
  const pick = (e: PointerEvent<HTMLDivElement>) => { const box = e.currentTarget.getBoundingClientRect(); setActive(Math.min(columns.length - 1, Math.max(0, Math.floor((e.clientX - box.left - left) / slot)))) }
  const keys = (e: KeyboardEvent) => { const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (step) { e.preventDefault(); setActive(i => Math.min(columns.length - 1, Math.max(0, (i ?? columns.length - (step < 0 ? 0 : 1)) + step))) } }
  return <div ref={ref} className="chart" role="group" aria-label={label} tabIndex={0} onKeyDown={keys} onPointerMove={pick} onPointerDown={pick} onPointerLeave={e => { if (e.pointerType === 'mouse') setActive(null) }} onBlur={() => setActive(null)}>
    <svg width={width} height={height} aria-hidden>
      {scale.map(v => <g key={v}><line x1={left} x2={width - right} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--c-border-strong)' : 'var(--c-border)'} /><text x={left - 8} y={y(v) + 4} textAnchor="end">{format(v)}</text></g>)}
      {columns.map((c, i) => {
        let up = 0, down = 0
        return <g key={c.label} opacity={active === null || active === i ? 1 : 0.45}>{c.parts.map((v, k) => {
          if (!v) return null
          const from = v > 0 ? up : down, to = from + v
          if (v > 0) up = to; else down = to
          // Parçalar arasında yüzey rengi ince bir boşluk kalır.
          const y0 = Math.min(y(from), y(to)), h = Math.abs(y(from) - y(to))
          return <rect key={k} x={x(i) - bar / 2} y={y0} width={bar} height={Math.max(0.5, h - (h > 3 ? 1.5 : 0))} rx={h > 4 ? 1.5 : 0} fill={paint(k)} />
        })}</g> })}
      {columns.map((c, i) => (columns.length - 1 - i) % every === 0 && <text key={c.label} x={x(i)} y={height - 4} textAnchor="middle">{c.label}</text>)}
    </svg>
    {point && <div className="chart-tip" aria-live="polite" style={x(active!) > width / 2 ? { right: width - x(active!) + 12 } : { left: x(active!) + 12 }}>{point.tip}</div>}
    <div className="legend">{names.map((n, k) => <span key={n}><i className="swatch" style={{ background: paint(k) }} />{n}</span>)}</div>
  </div>
}

export interface Slice { name: string; value: number }
/** Halka biçiminde pay grafiği; her dilimin adı, tutarı ve payı yanında yazar. Son dilim "Diğer" ise gridir. */
export function PieChart({ slices, label, format, total }: { slices: Slice[]; label: string; format: (v: number) => string; total: string }) {
  const sum = slices.reduce((s, x) => s + x.value, 0), r = 40, round = 2 * Math.PI * r
  if (sum <= 0) return null
  const paint = (s: Slice, i: number) => s.name === 'Diğer' || i > 4 ? 'var(--c-border-strong)' : `var(--c-cat-${i + 1})`
  return <div className="pie" role="group" aria-label={label}>
    <svg viewBox="0 0 100 100" aria-hidden>{slices.map((s, i) => {
      const from = slices.slice(0, i).reduce((a, x) => a + x.value, 0) / sum * round, size = s.value / sum * round, gap = slices.length > 1 ? 1 : 0
      return <circle key={s.name} cx={50} cy={50} r={r} fill="none" stroke={paint(s, i)} strokeWidth={16} strokeDasharray={`${Math.max(0.3, size - gap)} ${round}`} strokeDashoffset={-from} transform="rotate(-90 50 50)" />
    })}</svg>
    <ul>{slices.map((s, i) => <li key={s.name}><i style={{ background: paint(s, i) }} /><span className="grow">{s.name}</span><span className="num">{format(s.value)}</span><strong className="num">%{Math.round(s.value / sum * 100)}</strong></li>)}
      <li className="pie-total"><i /><span className="grow">Toplam</span><strong className="num">{total}</strong><span /></li></ul>
  </div>
}
