import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { monthName, dateName, localToday, useData } from '../app/data'
import { toast } from '../app/toast'
import { Card, Dialog, Field, Notice } from '../components/ui'
import { useAction } from '../components/useAction'
import { db, type Replaced } from '../db/db'
import { restoreReplaced } from '../sync/engine'
import { join, leave, start, SYNC_URL, useSync } from '../sync/runner'
import { TYPE_NAMES } from './typeNames'
import type { TxType } from '../engine/types'

const time = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' })

export function SyncCard() {
  const { meta } = useData()
  const link = useLiveQuery(() => db.sync.get('link').then(l => l ?? null))
  const replaced = useLiveQuery(() => db.replaced.count()) ?? 0
  const { status, error, at } = useSync()
  const [open, setOpen] = useState<'join' | 'code' | 'leave' | 'replaced' | null>(null)
  const action = useAction()
  const close = () => setOpen(null)
  const demo = meta.get('demo') === true
  if (!SYNC_URL) return <Card title="Cihazlar arasında eşitleme"><p className="muted">Eşitleme sunucusu henüz kurulmadı. O zamana kadar kayıtları şifreli yedekle taşıyabilirsin.</p></Card>
  if (link === undefined) return null
  const text = { idle: '', syncing: 'Eşitleniyor…', synced: at ? `Güncel, ${time.format(at)}` : 'Güncel', offline: 'İnternet yok; değişiklikler bağlanınca gönderilecek', missing: 'Çevrimiçi kopya bulunamadı', failed: 'Eşitlenemedi' }[status]
  return <Card title="Cihazlar arasında eşitleme">
    {!link ? <>
      <p className="muted">Kayıtların bu cihazda şifrelenir; sunucuda yalnız şifreli hâli durur.</p>
      {demo && <p className="muted">Örnek veri eşitlenmez. Bu cihazdan başlatmak için önce örneği sil.</p>}
      {action.error && <Notice kind="error">{action.error}</Notice>}
      <div className="actions"><button className="btn btn-secondary" onClick={() => setOpen('join')}>Koda bağlan</button>
        <button className="btn btn-primary" disabled={demo || action.busy} onClick={() => action.run(async () => { await start(); setOpen('code') })}>Bu cihazdan başlat</button></div>
    </> : <>
      <div className="list">
        <div className="list-row"><span className="grow">Durum<span className="subtle" role="status" style={{ display: 'block' }}>{text}</span></span></div>
        <div className="list-row"><span className="grow">Başka cihaz bağla</span><button className="btn btn-secondary btn-sm" onClick={() => setOpen('code')}>Kodu göster</button></div>
        {replaced > 0 && <div className="list-row"><span className="grow">İki cihazda birden değişen {replaced} kayıt<span className="subtle" style={{ display: 'block' }}>Son yazılan geçerli oldu; öncekini geri alabilirsin.</span></span><button className="btn btn-secondary btn-sm" onClick={() => setOpen('replaced')}>Bak</button></div>}
        <div className="list-row"><span className="grow">Bu cihazın bağlantısı</span><button className="btn btn-ghost btn-sm" onClick={() => setOpen('leave')}>Kes</button></div>
      </div>
      {(status === 'missing' || status === 'failed') && <Notice kind="error">{error} {status === 'missing' && 'Kayıtların bu cihazda duruyor. Bağlantıyı kesip yeniden başlatabilirsin.'}</Notice>}
    </>}
    {open === 'join' && <JoinDialog onClose={close} />}
    {open === 'code' && link && <CodeDialog code={link.code} onClose={close} />}
    {open === 'leave' && <LeaveDialog onClose={close} />}
    {open === 'replaced' && <ReplacedDialog onClose={close} />}
  </Card>
}

function CodeDialog({ code, onClose }: { code: string; onClose: () => void }) {
  const { error, run } = useAction()
  return <Dialog title="Eşitleme kodu" onClose={onClose}>
    <p>Diğer cihazda <strong>Ayarlar, Koda bağlan</strong> ile bu kodu gir.</p>
    <p className="sync-code" data-testid="sync-code">{code}</p>
    <Notice>Bu kod bütün kayıtlarını açar. Kimseyle paylaşma; bir kopyasını parola yöneticinde sakla.</Notice>
    {error && <Notice kind="error">{error}</Notice>}
    <button className="btn btn-primary btn-block" onClick={() => run(async () => {
      try { await navigator.clipboard.writeText(code) } catch { throw new Error('Kopyalanamadı; kodu elle seçip kopyala.') }
      toast('Kod kopyalandı')
    })}>Kodu kopyala</button>
  </Dialog>
}

function JoinDialog({ onClose }: { onClose: () => void }) {
  const { months, transactions, meta } = useData()
  const [code, setCode] = useState('')
  const { error, busy, run } = useAction()
  const has = meta.get('demo') !== true && months.length + transactions.length > 0
  return <Dialog title="Koda bağlan" onClose={onClose}>
    <form className="stack" onSubmit={e => { e.preventDefault(); run(async () => { await join(code); toast('Kayıtlar alındı'); onClose() }) }}>
      <Field label="Eşitleme kodu" hint="Kod, bağlı cihazda Ayarlar’da görünür">{id => <input id={id} className="input" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={e => setCode(e.target.value)} />}</Field>
      {has && <Notice>Bu cihazdaki {months.length} ay ve {transactions.length} işlem silinir, yerine diğer cihazdaki kayıtlar gelir. Bunlar diğer cihazda yoksa önce yedek al.</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <button className={'btn btn-block ' + (has ? 'btn-danger' : 'btn-primary')} disabled={busy || !code.trim()}>{busy ? 'Kayıtlar alınıyor…' : has ? 'Bağlan ve yerine koy' : 'Bağlan'}</button>
    </form>
  </Dialog>
}

function LeaveDialog({ onClose }: { onClose: () => void }) {
  const [remove, setRemove] = useState(false)
  const { error, busy, run } = useAction()
  return <Dialog title="Bağlantı kesilsin mi?" onClose={onClose}>
    <p>Kayıtlar bu cihazda kalır, yeni değişiklikler diğer cihazlara geçmez.</p>
    <label className="row"><input type="checkbox" checked={remove} onChange={e => setRemove(e.target.checked)} /> Çevrimiçi kopyayı da sil; bütün cihazların eşitlemesi durur</label>
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
      <button className="btn btn-danger" disabled={busy} onClick={() => run(async () => { await leave(remove); toast('Bağlantı kesildi'); onClose() })}>Bağlantıyı kes</button></div>
  </Dialog>
}

function ReplacedDialog({ onClose }: { onClose: () => void }) {
  const { assets } = useData()
  const rows = useLiveQuery(() => db.replaced.orderBy('id').reverse().toArray()) ?? []
  const { error, busy, run } = useAction()
  const name = ({ key, json }: Replaced) => {
    const v = JSON.parse(json) as { month?: string; date?: string; type?: TxType; assetId?: string | null; name?: string }
    if (key.startsWith('months:')) return monthName(v.month!) + ' kapanışı'
    if (key.startsWith('transactions:')) return [dateName(v.date!), TYPE_NAMES[v.type!], assets.find(a => a.id === v.assetId)?.ticker].filter(Boolean).join(', ')
    return key.startsWith('settings:') ? 'Dolar kuru' : v.name!
  }
  return <Dialog title="Geride kalan hâller" onClose={onClose}>
    {error && <Notice kind="error">{error}</Notice>}
    <div className="list">{rows.map(r => <div className="list-row" key={r.id}><span className="grow">{name(r)}<span className="subtle" style={{ display: 'block' }}>{dateName(localToday(new Date(r.at)))}, {time.format(r.at)}</span></span>
      <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => db.replaced.delete(r.id))}>At</button>
      <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run(async () => { await restoreReplaced(r.id); toast('Önceki hâli geçerli oldu') })}>Geri al</button></div>)}
      {!rows.length && <p className="muted">Bekleyen kayıt yok.</p>}</div>
  </Dialog>
}
