import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useWidth } from './scale'

export interface SankeyNode {
  id: string; label: string; value: number; color: string
  /** Adın altındaki satırlar; ilki tutardır. `tone` kârı ve zararı renklendirir. */
  lines: Array<string | { text: string; tone: 'up' | 'down' }>
  tip: ReactNode
  /** Yazının çubuğa göre yeri. */
  side: 'start' | 'end' | 'above'
  action?: { name: string; run: () => void }
}
export interface SankeyColumn { title: string; nodes: SankeyNode[]; /** Sütun bu düğümün hizasından ya da altından başlar; yoksa ortalanır. */ level?: string; below?: string }
export interface SankeyLink { from: string; to: string; value: number; color: string; tip: ReactNode; /** Şeridin alt kenarında koyu gösterilen bölümü. */ part?: number }

const BAR = 14, GAP = 10
const textHeight = (n: SankeyNode) => n.label ? 20 + n.lines.length * 16 : 0

/** Katmanlı para akışı. Şerit ve çubukların kalınlığı tutarla orantılıdır; `action` olan düğüme dokunulur. */
export function Sankey({ columns, links, label, wide }: { columns: SankeyColumn[]; links: SankeyLink[]; label: string; wide?: boolean }) {
  const [ref, width] = useWidth(), [tip, setTip] = useState<{ text: ReactNode; x: number; y: number } | null>(null)
  const heading = wide ? 30 : 0, tall = wide ? 280 : 230, total = Math.max(...columns.map(c => c.nodes.reduce((s, n) => s + n.value, 0)))
  if (!(total > 0)) return null
  const scale = tall / total, size = (v: number) => Math.max(2, v * scale)
  const room = (n: SankeyNode) => n.side === 'above' ? size(n.value) + textHeight(n) + 6 : Math.max(size(n.value), textHeight(n))
  const free = columns.filter(c => !c.level && !c.below), tallest = Math.max(...free.map(c => c.nodes.reduce((s, n) => s + room(n) + GAP, -GAP)))
  const at = new Map<string, { x: number; y: number; size: number; node: SankeyNode; out: number; in: number }>()
  for (const [i, c] of columns.entries()) {
    const own = c.nodes.reduce((s, n) => s + room(n) + GAP, -GAP), x = columns.length > 1 ? (width - BAR) * i / (columns.length - 1) : 0, ref = at.get(c.level ?? c.below ?? '')
    let y = ref ? c.level ? ref.y - (room(c.nodes[0]!) - size(c.nodes[0]!.value)) / 2 : ref.y + ref.size + GAP * 2 : heading + (tallest - own) / 2
    for (const n of c.nodes) { const h = size(n.value), r = room(n); at.set(n.id, { x, y: n.side === 'above' ? y + r - h : y + (r - h) / 2, size: h, node: n, out: 0, in: 0 }); y += r + GAP }
  }
  const height = Math.max(...[...at.values()].map(p => Math.max(p.y + p.size, p.node.side === 'above' ? 0 : p.y + p.size / 2 + textHeight(p.node) / 2))) + 6
  const ribbon = (x0: number, a: number, x1: number, b: number, h: number) => { const m = (x0 + x1) / 2
    return `M${x0} ${a}C${m} ${a} ${m} ${b} ${x1} ${b}v${h}C${m} ${b + h} ${m} ${a + h} ${x0} ${a + h}Z` }
  const drawn = links.flatMap(l => { const a = at.get(l.from), b = at.get(l.to)
    if (!a || !b || l.value <= 0) return []
    const h = l.value * scale, y0 = a.y + a.out, y1 = b.y + b.in, x0 = a.x + BAR, x1 = b.x, m = (x0 + x1) / 2, part = (l.part ?? 0) * scale
    a.out += h; b.in += h
    return [{ ...l, d: ribbon(x0, y0, x1, y1, Math.max(h, 1)), part: part > 0 ? ribbon(x0, y0 + h - part, x1, y1 + h - part, part) : null, line: `M${x0} ${y0 + h / 2}C${m} ${y0 + h / 2} ${m} ${y1 + h / 2} ${x1} ${y1 + h / 2}`, h }] })
  const show = (text: ReactNode) => (e: PointerEvent<SVGGElement>) => { const box = ref.current!.getBoundingClientRect(); setTip({ text, x: e.clientX - box.left, y: e.clientY - box.top }) }
  const press = (run: () => void) => { setTip(null); run() }
  return <div ref={ref} className="chart sankey" role="group" aria-label={label} onPointerLeave={() => setTip(null)}>
    <svg width={width} height={height}>
      {wide && columns.map((c, i) => <text key={c.title} className="sankey-title" x={i === columns.length - 1 ? width : columns.length > 1 ? (width - BAR) * i / (columns.length - 1) + (i && c.nodes[0]?.side === 'above' ? BAR / 2 : 0) : 0} y={12} textAnchor={i === columns.length - 1 ? 'end' : i && c.nodes[0]?.side === 'above' ? 'middle' : 'start'}>{c.title}</text>)}
      {drawn.map(l => <g key={l.from + l.to} className="sankey-link" onPointerMove={show(l.tip)} onPointerDown={show(l.tip)}>
        <path d={l.d} fill={l.color} opacity={0.24} />{l.part && <path d={l.part} fill={l.color} opacity={0.34} />}
        {l.h > 6 && <path className="sankey-motion" d={l.line} aria-hidden />}</g>)}
      {[...at.values()].map(({ x, y, size: h, node: n }) => {
        const above = n.side === 'above', middle = above && x > 0, tx = middle ? x + BAR / 2 : above ? x : n.side === 'start' ? x + BAR + 8 : x - 8, anchor = middle ? 'middle' : above || n.side === 'start' ? 'start' : 'end'
        const top = above ? y - textHeight(n) - 6 : y + h / 2 - textHeight(n) / 2, act = n.action, span = Math.min(220, (width - BAR) / Math.max(1, columns.length - 1) - BAR - 10)
        const keys = act && ((e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(act.run) } })
        return <g key={n.id} className={act ? 'sankey-node active' : 'sankey-node'} {...act && { role: 'button', tabIndex: 0, 'aria-label': `${n.label}: ${act.name}`, onClick: () => press(act.run), onKeyDown: keys }} onPointerMove={show(n.tip)}>
          <rect className="sankey-hit" x={middle ? tx - span / 2 : anchor === 'end' ? tx - span : Math.min(x, tx)} y={Math.min(top, y)} width={span + (anchor === 'end' ? BAR + 8 : 0)} height={Math.max(textHeight(n), above ? h + textHeight(n) + 6 : h)} rx={8} />
          <rect x={x} y={y} width={BAR} height={h} rx={3} fill={n.color} />
          {n.label && <text className="sankey-name" x={tx} y={top + 14} textAnchor={anchor}>{n.label}{act && ' ›'}</text>}
          {n.lines.map((line, i) => <text key={i} className={'sankey-line' + (i ? '' : ' first') + (typeof line === 'string' ? '' : ' ' + line.tone)} x={tx} y={top + 31 + i * 16} textAnchor={anchor}>{typeof line === 'string' ? line : line.text}</text>)}
        </g> })}
    </svg>
    {tip && <div className="chart-tip" style={{ top: tip.y + 14, ...tip.x > width / 2 ? { right: width - tip.x + 8 } : { left: tip.x + 8 } }}>{tip.text}</div>}
  </div>
}
