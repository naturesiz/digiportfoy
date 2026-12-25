import { useState } from 'react'
import { useShow } from '../app/data'
import { toast } from '../app/toast'
import { PairBars } from '../components/charts'
import { Card, Dialog, Field, Notice, NumberInput } from '../components/ui'
import { useAction } from '../components/useAction'
import { savePlan } from '../db/repo'
import { parseInput, plain } from '../engine/numbers'
import type { RiskPlan } from '../engine/plans'
import { targetRows } from '../engine/risk'

const share = (v: number) => plain(v * 100, 1) + '%'
/** Bundan küçük fark için alım satım değmez. */
const CLOSE = 0.02

/** Sınıfların olması istenen payı, bugünkü payı ve hedefe gelmek için gereken alım satım. */
export function TargetCard({ plan, weights }: { plan: RiskPlan; weights: ReadonlyMap<string, number> }) {
  const { show, signed } = useShow(), [editing, setEditing] = useState(false)
  const rows = targetRows(plan, weights), total = [...weights.values()].reduce((s, v) => s + v, 0), off = rows?.filter(r => Math.abs(r.gap) >= CLOSE) ?? []
  return <Card title="Hedef dağılımın" action={<button className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>{rows ? 'Hedefi değiştir' : 'Hedef yaz'}</button>}>
    {rows ? <>
      <PairBars names={['Bugün', 'Hedef']} items={rows.map(r => ({ label: r.name, values: [r.now, r.target] }))} format={share} />
      <div className="table-wrap"><table className="table"><thead><tr><th>Sınıf</th><th className="n">Fark</th><th className="n">Hedefe gelmek için</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.name}><td><strong>{r.name}</strong></td><td className="n">{r.gap > 0 ? '−' : r.gap < 0 ? '+' : ''}{share(Math.abs(r.gap))}</td>
          <td className="n">{Math.abs(r.gap) < CLOSE ? <span className="badge badge-success">Yerinde</span> : <>{signed(r.gap * total)}<small>{r.gap > 0 ? 'al' : 'azalt'}</small></>}</td></tr>)}</tbody></table></div>
      <p className="field-hint">{off.length ? `${off.length} sınıf hedefinden 2 puandan fazla uzak. ` : 'Bütün sınıflar hedefine yakın. '}Fark, bugünkü payın hedefin ne kadar üstünde ya da altında olduğudur. Satmadan dengelemek istersen yeni parayı önce “al” yazanlara koy; portföyün {show(total)}.</p>
    </> : <p className="muted">Her sınıfın portföyünde ne kadar yer tutmasını istediğini yaz; bugün nerede olduğun ve hedefe gelmek için ne almak gerektiği burada çıksın.</p>}
    {editing && <TargetDialog plan={plan} weights={weights} onClose={() => setEditing(false)} />}
  </Card>
}

function TargetDialog({ plan, weights, onClose }: { plan: RiskPlan; weights: ReadonlyMap<string, number>; onClose: () => void }) {
  const total = [...weights.values()].reduce((s, v) => s + v, 0), has = plan.classes.some(c => c.target)
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(plan.classes.map(c => [c.name, c.target ? plain(c.target * 100, 1) : ''])))
  const { error, busy, run } = useAction()
  const values = plan.classes.map(c => { const raw = text[c.name]?.trim(); return raw ? parseInput(raw) : 0 }), sum = values.reduce<number>((s, v) => s + (v ?? 0), 0)
  const today = () => setText(Object.fromEntries(plan.classes.map(c => { const w = (weights.get(c.name) ?? 0) / total; return [c.name, w ? plain(w * 100, 0) : ''] })))
  const save = (next: Array<number | null>) => run(async () => {
    if (next.some(v => v === null || v < 0 || v > 100)) throw new Error('Yüzdeleri 0 ile 100 arasında yaz.')
    await savePlan({ ...plan, classes: plan.classes.map((c, i) => ({ name: c.name, expected: c.expected, risk: c.risk, ...next[i] ? { target: next[i] / 100 } : {} })), updatedAt: Date.now() })
    toast('Kaydedildi'); onClose()
  })
  return <Dialog title="Hedef dağılım" onClose={onClose}>
    <p className="muted">Boş bıraktığın sınıfın hedefi sıfırdır. <button type="button" className="btn btn-sm btn-ghost" onClick={today}>Bugünkünden başla</button></p>
    <div className="form-grid">{plan.classes.map(c => <Field key={c.name} label={`${c.name}, %`}>{id => <NumberInput id={id} value={text[c.name] ?? ''} onChange={v => setText(t => ({ ...t, [c.name]: v }))} />}</Field>)}</div>
    <p className="field-hint" role="status">Toplam %{plain(sum, 1)}{Math.abs(sum - 100) > 0.5 && sum > 0 ? ', 100 olmalı' : ''}.</p>
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions">{has && <button className="btn btn-ghost" style={{ marginRight: 'auto' }} disabled={busy} onClick={() => void save(values.map(() => 0))}>Hedefi kaldır</button>}
      <button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" disabled={busy || Math.abs(sum - 100) > 0.5} onClick={() => void save(values)}>Kaydet</button></div>
  </Dialog>
}
