import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { AlertTriangle, ChevronDown, Eye, EyeOff, X } from 'lucide-react'
import { amount, signedAmount, useData } from '../app/data'
import { togglePrivacy } from '../app/privacy'
import { parseInput, percent } from '../engine/numbers'
import type { Unit } from '../engine/positions'
import { setMeta } from '../db/repo'
import { useAction } from './useAction'

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <header className="page-header">
      <div><h1 className="page-title">{title}</h1>{subtitle && <p className="page-subtitle">{subtitle}</p>}</div>
      {children && <div className="row wrap">{children}</div>}
    </header>
  )
}

export function Card({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      {title && <div className="section-head"><h2 className="section-title">{title}</h2>{action}</div>}
      {children}
    </section>
  )
}

/** Başlığına dokununca açılan kart; sayfa her geldiğinde kapalıdır. */
export function FoldCard({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  // İçerik ilk açılışta çizilir; kapalı duran grafikler sayfayı ağırlaştırmaz.
  const [seen, setSeen] = useState(false)
  return <details className="card fold" onToggle={e => { if (e.currentTarget.open) setSeen(true) }}><summary><span className="grow"><h2 className="section-title">{title}</h2>{hint && <span className="subtle small">{hint}</span>}</span><ChevronDown size={18} aria-hidden /></summary><div className="fold-body">{seen && children}</div></details>
}

export function Notice({ kind = '', children }: { kind?: '' | 'error' | 'info'; children: ReactNode }) {
  return <div className={'notice ' + kind} role={kind === 'error' ? 'alert' : undefined}><AlertTriangle aria-hidden /><div className="grow">{children}</div></div>
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{children}</div>
}

/** Tutar, verilmezse seçilen para biriminde; bilinmiyorsa çizgi. İşaret her zaman yazılır, anlam renkte kalmaz. */
export function Money({ value, unit: given, signed = false }: { value: number | null; unit?: Unit; signed?: boolean }) {
  const { unit: chosen } = useData(), unit = given ?? chosen
  if (value === null) return <span className="subtle">–</span>
  const v = Math.abs(value) < 0.5 ? 0 : value
  return <span className={'amount' + (signed && v ? v > 0 ? ' up' : ' down' : '')}>{(signed ? signedAmount : amount)(v, unit)}</span>
}
export function Rate({ value }: { value: number | null }) {
  return <span className={value ? value > 0 ? 'up' : 'down' : 'subtle'}>{percent(value)}</span>
}
export function Stat({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return <div className="card"><div className="stat-label">{label}</div><div className="stat">{children}</div>{hint && <div className="field-hint">{hint}</div>}</div>
}

/** Bütün ekranlardaki tutarların para birimi. */
export function UnitToggle({ short }: { short?: boolean }) {
  const { unit } = useData()
  return (
    <div className="segmented unit-toggle" role="group" aria-label="Para birimi">
      {(['USD', 'TRY'] as const).map(u => (
        <button key={u} type="button" aria-label={u === 'USD' ? 'Dolar' : 'TL'} aria-pressed={unit === u} onClick={() => void setMeta('unit', u)}>{short ? u === 'USD' ? '$' : '₺' : u === 'USD' ? 'Dolar' : 'TL'}</button>
      ))}
    </div>
  )
}

export function PrivacyToggle({ label }: { label?: boolean }) {
  const { hidden } = useData(), text = hidden ? 'Tutarları göster' : 'Tutarları gizle', Icon = hidden ? EyeOff : Eye
  return <button type="button" className={label ? 'nav-item' : 'icon-btn'} aria-label={text} title={text} onClick={togglePrivacy}><Icon />{label && ` ${text}`}</button>
}

/** `onClear` verilirse başlığın yanında alanı boşaltan düğme çıkar; iPad’de ay alanı başka türlü silinemiyor. */
export function Field({ label, hint, onClear, children }: { label: string; hint?: ReactNode; onClear?: () => void; children: (id: string) => ReactNode }) {
  const id = useId()
  return <div className="field"><span className="field-top"><label className="field-label" htmlFor={id}>{label}</label>{onClear && <button type="button" className="link-btn small" aria-label={`${label}: boşalt`} onClick={onClear}>Boşalt</button>}</span>{children(id)}{hint && <span className="field-hint">{hint}</span>}</div>
}

type NumberProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onChange: (v: string) => void; signed?: boolean }
/** Metin olarak tutulur; okunamayan değer alanda kalır ve işaretlenir. */
export function NumberInput({ value, onChange, signed, ...rest }: NumberProps) {
  const bad = value.trim() !== '' && (parseInput(value) === null || !signed && parseInput(value)! < 0)
  // iPhone'un ondalık klavyesinde eksi tuşu yoktur.
  return <input {...rest} className="input num" type="text" autoComplete="off" inputMode={signed ? 'text' : 'decimal'} aria-invalid={bad}
    style={bad ? { borderColor: 'var(--c-danger)' } : undefined} value={value} onChange={e => onChange(e.target.value)} />
}
export function Dialog({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} className={wide ? 'dialog wide' : 'dialog'} aria-labelledby={id} onCancel={e => { e.preventDefault(); onClose() }}>
      <div className="stack">
        <div className="row-between"><h2 id={id}>{title}</h2><button type="button" className="icon-btn" aria-label="Kapat" onClick={onClose}><X /></button></div>
        {children}
      </div>
    </dialog>
  )
}

export function Confirm({ title, action, onConfirm, onClose, children }: { title: string; action: string; onConfirm: () => Promise<unknown>; onClose: () => void; children: ReactNode }) {
  const { error, busy, run } = useAction()
  return (
    <Dialog title={title} onClose={onClose}>
      <div>{children}</div>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="actions">
        <button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
        <button className="btn btn-danger" disabled={busy} onClick={() => run(async () => { await onConfirm(); onClose() })}>{action}</button>
      </div>
    </Dialog>
  )
}
