import { useEffect, useRef, useState } from 'react'

export function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  useEffect(() => {
    const o = new ResizeObserver(([e]) => { if (e) setWidth(Math.max(200, e.contentRect.width)) })
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  return [ref, width] as const
}

export function ticks(min: number, max: number, count = 4) {
  const span = max - min || 1
  const raw = span / count, power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(s => s >= raw)!
  const list: number[] = []
  for (let v = Math.floor(min / step) * step; v < max + step * 0.999; v += step) list.push(Math.abs(v) < step / 1e6 ? 0 : v)
  return list
}
