import { useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { toast } from '../app/toast'
import { parseInput, plain } from '../engine/numbers'
import { Dialog, Field, Notice, NumberInput, PageHeader } from './ui'
import { useAction } from './useAction'

const PAGES = [['', 'Genel'], ['/nakit', 'Nakit akışı'], ['/gecmis', 'Geçmiş'], ['/butce', 'Bütçe'], ['/skor', 'Skor'], ['/risk', 'Risk'], ['/emeklilik', 'Emeklilik'], ['/simulasyon', 'Simülasyon'], ['/ev', 'Ev'], ['/kredi', 'Kredi'], ['/altin', 'Altın ve kur'], ['/harcama', 'Harcama']] as const
export function AnalysisHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return <>
    <PageHeader title={title} subtitle={subtitle}>{children}</PageHeader>
    <nav className="subnav" aria-label="Analiz sayfaları">{PAGES.map(([to, label]) => <NavLink key={to} to={'/analiz' + to} end className="chip">{label}</NavLink>)}</nav>
  </>
}

/** Boş plan ekranlarında: aynı bilgiler Numbers dosyasıyla da gelebilir. */
export const FromFile = () => <>Numbers aktarım dosyan varsa hepsi birlikte de gelir: <Link className="link" to="/ayarlar"><u>Ayarlar, Dosya aç</u></Link>.</>

/** `rate` yüzde olarak yazılır, 0,01 = %1 olarak saklanır. `empty` alan boş bırakılabilir ve null olur. */
export interface Spec<K extends string> { key: K; label: string; kind: 'number' | 'rate' | 'month' | 'text'; hint?: string; empty?: boolean; signed?: boolean; /** Öteki alanların yazısına göre alan hiç sorulmaz; boş kaydedilir. */ hide?: (text: Record<string, string>) => boolean }
type Value = string | number | null

const show = (kind: string, v: Value | undefined) => v === null || v === undefined ? '' : typeof v === 'string' ? v : plain(kind === 'rate' ? v * 100 : v)

/** Plan varsayımlarının penceresi. Alanlar metin olarak durur; kaydederken okunur. */
export function PlanDialog<K extends string>({ title, specs, initial, note, onSave, onClose }: {
  title: string; specs: ReadonlyArray<Spec<K>>; initial: Partial<Record<K, Value>>; note?: ReactNode
  onSave: (values: Record<K, never>) => Promise<unknown>; onClose: () => void
}) {
  const [text, setText] = useState(() => Object.fromEntries(specs.map(s => [s.key, show(s.kind, initial[s.key])])) as Record<K, string>)
  const { error, busy, run } = useAction()
  const read = (s: Spec<K>): Value => {
    if (s.hide?.(text)) return null
    const raw = text[s.key].trim()
    if (!raw) { if (s.empty) return null; throw new Error(`“${s.label}” boş bırakılamaz.`) }
    if (s.kind === 'text') return raw
    if (s.kind === 'month') { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) throw new Error(`“${s.label}” 2026-01 gibi yazılmalı.`); return raw }
    const n = parseInput(raw)
    if (n === null || !s.signed && n < 0) throw new Error(`“${s.label}” okunamadı.`)
    return s.kind === 'rate' ? n / 100 : n
  }
  return <Dialog title={title} onClose={onClose}>
    {note && <p className="muted">{note}</p>}
    <div className="form-grid">{specs.filter(s => !s.hide?.(text)).map(s => <Field key={s.key} label={s.label} hint={s.hint} onClear={s.kind === 'month' && s.empty && text[s.key] ? () => setText(t => ({ ...t, [s.key]: '' })) : undefined}>{id => s.kind === 'number' || s.kind === 'rate'
      ? <NumberInput id={id} signed={s.signed} value={text[s.key]} onChange={v => setText(t => ({ ...t, [s.key]: v }))} />
      : <input id={id} className="input" type={s.kind} placeholder={s.kind === 'month' ? '2026-01' : undefined} value={text[s.key]} onChange={e => setText(t => ({ ...t, [s.key]: e.target.value }))} />}</Field>)}</div>
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
      <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => {
        await onSave(Object.fromEntries(specs.map(s => [s.key, read(s)])) as Record<K, never>); toast('Kaydedildi'); onClose()
      })}>Kaydet</button></div>
  </Dialog>
}
