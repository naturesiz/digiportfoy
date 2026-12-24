import { useState } from 'react'
import { useData } from '../app/data'
import { toast } from '../app/toast'
import { Card, Field, Money, Notice, NumberInput, Stat } from '../components/ui'
import { useAction } from '../components/useAction'
import { savePlan } from '../db/repo'
import { trialMonth } from '../engine/budget'
import { parseInput, plain } from '../engine/numbers'

const FIELDS = [['hours', 'Çalışacağın saat'], ['hourly', 'Saat ücreti, ₺'], ['bonus', 'İkramiye, ₺'], ['allowance', 'Harcırah, ₺'], ['expense', 'Gider, ₺']] as const
type Key = typeof FIELDS[number][0]

/** Şu kadar saat çalışırsam ay nasıl kapanır? `planned` ayın plandaki gideridir, TL. */
export function TrialCard({ planned }: { planned: number }) {
  const { plans, unit, usdTry } = useData(), plan = plans.find(p => p.id === 'budget')
  const [text, setText] = useState<Record<Key, string>>(() => { const t = plan?.trial, show = (v: number | null | undefined) => v ? plain(v) : ''
    return { hours: show(t?.hours), hourly: show(t?.hourly), bonus: show(t?.bonus), allowance: show(t?.allowance), expense: show(t?.expense) } })
  const { error, busy, run } = useAction()
  const read = (key: Key) => text[key].trim() ? parseInput(text[key]) : 0, values = { hours: read('hours'), hourly: read('hourly'), bonus: read('bonus'), allowance: read('allowance'), expense: read('expense') }
  const bad = FIELDS.find(([k]) => { const v = values[k]; return v === null || v < 0 }), own = text.expense.trim() ? values.expense : null
  const r = bad ? null : trialMonth({ hours: values.hours!, hourly: values.hourly!, bonus: values.bonus!, allowance: values.allowance!, expense: own ?? planned })
  const money = (v: number) => unit === 'TRY' ? v : usdTry ? v / usdTry : null
  return <Card title="Ay denemesi: şu kadar saat çalışırsam?">
    <div className="form-grid spaced">{FIELDS.map(([k, label]) => <Field key={k} label={label} hint={k === 'expense' ? 'Boşsa ayın planı' : undefined}>{id => <NumberInput id={id} value={text[k]} onChange={v => setText(t => ({ ...t, [k]: v }))} />}</Field>)}</div>
    {bad && <Notice kind="error">“{bad[1]}” okunamadı.</Notice>}
    {r && r.income > 0 && <div className="grid grid-3">
      <Stat label="Gelir" hint={r.needed === null ? 'Saat ücretini yazınca gereken saat çıkar' : `Gideri karşılamak için ${plain(Math.ceil(r.needed), 0)} saat yeter`}><Money value={money(r.income)} /></Stat>
      <Stat label="Gider" hint={own === null ? 'Ayın planından' : 'Yazdığın tutar'}><Money value={money(own ?? planned)} /></Stat>
      <Stat label="Birikim" hint={r.rate === null ? '' : `Gelirin %${plain(r.rate * 100, 0)} kadarı`}><Money value={money(r.saving)} signed /></Stat>
    </div>}
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions" style={{ marginTop: 'var(--space-4)' }}><button className="btn btn-secondary btn-sm" disabled={busy || !!bad} onClick={() => run(async () => {
      await savePlan({ id: 'budget', lateDay: plan?.lateDay ?? null, trial: { hours: values.hours!, hourly: values.hourly!, bonus: values.bonus!, allowance: values.allowance!, expense: own }, updatedAt: Date.now() }); toast('Deneme saklandı')
    })}>Denemeyi sakla</button></div>
  </Card>
}
