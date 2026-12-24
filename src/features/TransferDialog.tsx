import { useState } from 'react'
import { dateName, monthName, useData } from '../app/data'
import { toast } from '../app/toast'
import { Dialog, Field, Notice } from '../components/ui'
import { useAction } from '../components/useAction'
import { applyTransfer } from '../db/repo'
import { plain, signedUsd, usd } from '../engine/numbers'
import { compareTransfer, planTransfer, readTransfer, type TransferComparison, type TransferFile } from '../engine/transfer'

const NAMES = { months: 'ay kapanışı', transactions: 'işlem', accounts: 'hesap', assets: 'ürün', loans: 'kredi', plans: 'plan', expenses: 'aylık kart dökümü' } as const
const count = (list: Record<keyof typeof NAMES, number>) =>
  (Object.keys(NAMES) as Array<keyof typeof NAMES>).filter(k => list[k]).map(k => `${list[k]} ${NAMES[k]}`).join(', ')

export function TransferDialog({ onClose }: { onClose: () => void }) {
  const data = useData()
  const [file, setFile] = useState<TransferFile | null>(null)
  const { error, busy, run } = useAction()
  const plan = file && planTransfer(file, data), difference = file && compareTransfer(file, data)
  const size = (o: Record<keyof typeof NAMES, unknown[]>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.length])) as Record<keyof typeof NAMES, number>
  const months = file?.months.map(m => m.month).sort() ?? []
  const old = plan ? count(size(plan.remove)) : '', kept = plan ? count(plan.kept) : ''
  return <Dialog title="Numbers aktarımı" onClose={onClose}>
    <p className="muted">Numbers dosyalarından hazırlanan aktarım dosyasını seç. Yeni aktarım öncekinin yerine geçer; elle yazdığın kayıtlara dokunmaz.</p>
    <Field label="Aktarım dosyası">{id => <input id={id} type="file" className="input" accept=".json,application/json" onChange={e => { const f = e.target.files?.[0]; if (f) run(async () => { setFile(null); setFile(readTransfer(await f.text())) }) }} />}</Field>
    {file && plan && <div className="card card-flat">
      <strong>{dateName(file.date)} tarihli dosya</strong>
      <p>{count(size(plan.put)) || 'Yazılacak yeni kayıt yok'}{months.length > 0 && `. Aylar: ${monthName(months[0]!)} – ${monthName(months.at(-1)!)}`}</p>
      {old && <p>Yeni dosyada olmadığı için silinecek eski aktarım kayıtları: {old}.</p>}
      {kept && <p>Elle yazdığın ya da düzelttiğin için olduğu gibi kalacak: {kept}.</p>}
      {file.notes.length > 0 && <><p>Dosya hazırlanırken düzeltilenler:</p><ul>{file.notes.map(n => <li key={n}>{n}</li>)}</ul></>}
    </div>}
    {difference && <Differences difference={difference} />}
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
      <button className="btn btn-primary" disabled={busy || !file} onClick={() => run(async () => { await applyTransfer(file!); toast('Numbers kayıtları yüklendi'); onClose() })}>Yükle</button></div>
  </Dialog>
}

/** Yüklemeden önce: dosya ile uygulamadaki kayıtlar nerede ayrılıyor? */
function Differences({ difference: { months, quantities } }: { difference: TransferComparison }) {
  if (!months.length && !quantities.length) return null
  return <div className="card card-flat">
    <strong>Uygulamadakinden farklı olanlar</strong>
    {months.length > 0 && <div className="table-wrap"><table className="table">
      <thead><tr><th>Ay</th><th className="n">Uygulamada</th><th className="n">Dosyada</th><th className="n">Fark</th></tr></thead>
      <tbody>{months.flatMap(m => [m.close, m.contribution, m.result].filter(c => Math.abs(c.now - c.file) >= 1).map(c => <tr key={m.month + c.name}>
        <td>{monthName(m.month)}<small>{c.name}, {m.kept ? 'seninki kalır' : 'dosyadaki yazılır'}</small></td><td className="n">{usd(c.now)}</td><td className="n">{usd(c.file)}</td><td className="n">{signedUsd(c.file - c.now)}</td></tr>))}</tbody></table></div>}
    {quantities.length > 0 && <div className="table-wrap"><table className="table">
      <thead><tr><th>Eldeki adet</th><th className="n">Uygulamada</th><th className="n">Dosyada</th></tr></thead>
      <tbody>{quantities.map(q => <tr key={q.name}><td>{q.name}</td><td className="n">{plain(q.now, 4)}</td><td className="n">{plain(q.file, 4)}</td></tr>)}</tbody></table></div>}
  </div>
}
