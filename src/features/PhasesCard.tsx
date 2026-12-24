import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { monthName, useData, useShow } from '../app/data'
import { toast } from '../app/toast'
import { Card, Dialog, Field, Notice, NumberInput, Rate } from '../components/ui'
import { useAction } from '../components/useAction'
import { savePlan } from '../db/repo'
import { parseInput, plain } from '../engine/numbers'
import { startSimulationPlan } from '../engine/phases'

/** Aylık katkının değişeceği dönemler. Emeklilik, ev ve simülasyon aynı evreleri kullanır. */
export function PhasesCard() {
  const { plans } = useData(), { show } = useShow()
  const [editing, setEditing] = useState(false)
  const phases = plans.find(p => p.id === 'simulation')?.phases ?? []
  return <Card title="Katkı evreleri" action={<button className="btn btn-sm btn-secondary" onClick={() => setEditing(true)}>{phases.length ? 'Değiştir' : 'Evre ekle'}</button>}>
    {phases.length > 0 && <div className="table-wrap"><table className="table">
      <thead><tr><th>Başlangıç</th><th className="n">Aylık katkı</th><th className="n">Yıllık artış</th></tr></thead>
      <tbody>{phases.map(p => <tr key={p.from}><td><strong>{p.name || monthName(p.from)}</strong>{p.name && <small>{monthName(p.from)}</small>}</td><td className="n">{show(p.monthly)}</td><td className="n"><Rate value={p.growth} /></td></tr>)}</tbody>
    </table></div>}
    <p className="field-hint">{phases.length ? 'Bir evre, sonraki başlayana kadar sürer. ' : 'Kredi bitince ya da çocuk okulu bitirince katkın değişecekse dönemleri buraya yaz. '}Emeklilik, ev ve simülasyon hesapları bu tutarları kullanır.</p>
    {editing && <PhasesDialog onClose={() => setEditing(false)} />}
  </Card>
}

interface Row { from: string; name: string; monthly: string; growth: string }
function PhasesDialog({ onClose }: { onClose: () => void }) {
  const { plans, today } = useData(), plan = plans.find(p => p.id === 'simulation') ?? startSimulationPlan()
  const blank = (): Row => ({ from: '', name: '', monthly: '', growth: '0' })
  const [rows, setRows] = useState<Row[]>(() => plan.phases.length ? plan.phases.map(p => ({ from: p.from, name: p.name, monthly: plain(p.monthly), growth: plain(p.growth * 100) })) : [{ ...blank(), from: today.slice(0, 7) }])
  const { error, busy, run } = useAction()
  const set = (i: number, change: Partial<Row>) => setRows(list => list.map((r, k) => k === i ? { ...r, ...change } : r))
  const save = () => run(async () => {
    const phases = rows.map((r, i) => {
      const monthly = parseInput(r.monthly), growth = parseInput(r.growth || '0')
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.from)) throw new Error(`${i + 1}. evrenin başlangıç ayı 2026-01 gibi yazılmalı.`)
      if (monthly === null || monthly < 0 || growth === null || growth <= -100) throw new Error(`${i + 1}. evrenin tutarı ya da artışı okunamadı.`)
      return { from: r.from, name: r.name.trim(), monthly, growth: growth / 100 }
    }).sort((a, b) => a.from.localeCompare(b.from))
    if (phases.some((p, i) => p.from === phases[i - 1]?.from)) throw new Error('İki evre aynı ayda başlayamaz.')
    await savePlan({ ...plan, phases, updatedAt: Date.now() }); toast('Kaydedildi'); onClose()
  })
  return <Dialog title="Katkı evreleri" wide onClose={onClose}>
    <p className="muted">Tutarlar bugünkü dolarla ve aylıktır. İlk evreden önceki aylarda planındaki katkı geçerlidir.</p>
    {rows.map((r, i) => <div className="card card-flat" key={i}><div className="form-grid">
      <Field label="Başlangıç ayı">{id => <input id={id} className="input" type="month" placeholder="2026-01" value={r.from} onChange={e => set(i, { from: e.target.value })} />}</Field>
      <Field label="Adı">{id => <input id={id} className="input" placeholder="Kredi bittikten sonra" maxLength={100} value={r.name} onChange={e => set(i, { name: e.target.value })} />}</Field>
      <Field label="Aylık katkı, $">{id => <NumberInput id={id} value={r.monthly} onChange={monthly => set(i, { monthly })} />}</Field>
      <Field label="Yıllık artış, %" hint="Enflasyonun üstünde">{id => <NumberInput id={id} signed value={r.growth} onChange={growth => set(i, { growth })} />}</Field>
    </div><div className="actions"><button className="btn btn-sm btn-ghost" onClick={() => setRows(list => list.filter((_, k) => k !== i))}><Trash2 size={16} aria-hidden /> Evreyi sil</button></div></div>)}
    <div><button className="btn btn-sm btn-secondary" disabled={rows.length >= 20} onClick={() => setRows(list => [...list, blank()])}><Plus size={16} aria-hidden /> Evre ekle</button></div>
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button><button className="btn btn-primary" disabled={busy} onClick={save}>Kaydet</button></div>
  </Dialog>
}
