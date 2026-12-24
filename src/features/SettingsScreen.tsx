import { useState, type ChangeEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { dateName, localToday, monthName, useData } from '../app/data'
import { toast } from '../app/toast'
import { applyUpdate, checkUpdates, useUpdates } from '../app/updates'
import { Card, Confirm, Dialog, Field, Notice, NumberInput, PageHeader } from '../components/ui'
import { useAction } from '../components/useAction'
import { createBackup, MIN_PASSWORD, openBackup } from '../db/backup'
import { db } from '../db/db'
import { applyImport, clearAll, deleteAccount, lastLoad, readAll, replaceAll, saveAccount, setMeta, undoLastLoad, type Data } from '../db/repo'
import { buildImport, type ImportKind, type ImportOptions } from '../engine/importer'
import { parseInput, plain } from '../engine/numbers'
import { ASSET_CLASSES, type Account } from '../engine/types'
import { SyncCard } from './SyncCard'
import { TransferDialog } from './TransferDialog'

const PREVIEW = import.meta.env.MODE === 'onizleme'

export default function SettingsScreen() {
  const { meta } = useData()
  const linked = useLiveQuery(() => db.sync.count()) === 1
  const [open, setOpen] = useState<'import' | 'transfer' | 'backup' | 'restore' | 'clear' | 'undo' | null>(null)
  const theme = meta.get('theme') ?? 'system'
  const backupAt = Number(meta.get('backupAt') ?? 0)
  const demo = meta.get('demo') === true
  const loaded = lastLoad(meta)
  const close = () => setOpen(null)
  return <>
    <PageHeader title="Ayarlar" subtitle={linked ? 'Verilerin cihazlarında durur, dışarı yalnız şifreli çıkar' : 'Verilerin yalnız bu cihazda durur'} />
    <Card title="Yedek"><div className="list">
      <div className="list-row"><span className="grow">Şifreli yedek<span className="subtle" style={{ display: 'block' }}>{PREVIEW ? 'Önizlemede dosya kaydedilemez' : backupAt ? `Son yedek: ${dateName(localToday(new Date(backupAt)))}` : 'Henüz alınmadı'}</span></span><button className="btn btn-primary btn-sm" disabled={PREVIEW} onClick={() => setOpen('backup')}>Yedek al</button></div>
      <div className="list-row"><span className="grow">Yedekten geri yükle</span><button className="btn btn-secondary btn-sm" onClick={() => setOpen('restore')}>Dosya seç</button></div>
    </div></Card>
    <SyncCard />
    <Card title="Eski kayıtlar"><div className="list"><div className="list-row"><span className="grow">Numbers aktarımı<span className="subtle" style={{ display: 'block' }}>{demo ? 'Önce örnek veriyi sil.' : 'Numbers ve bütçe dosyalarından hazırlanan tek dosya'}</span></span>
      <button className="btn btn-primary btn-sm" disabled={demo} onClick={() => setOpen('transfer')}>Dosya aç</button></div>
      {loaded !== null && <div className="list-row"><span className="grow">Son yüklemeyi geri al<span className="subtle" style={{ display: 'block' }}>{dateName(localToday(new Date(loaded)))} günü yüklenen dosya</span></span>
        <button className="btn btn-secondary btn-sm" onClick={() => setOpen('undo')}>Geri al</button></div>}
      <div className="list-row"><span className="grow">CSV dosyasından içe aktar<span className="subtle" style={{ display: 'block' }}>{demo ? 'Önce örnek veriyi sil; gerçek kayıtlar örnekle karışmasın.' : 'Aylık tablo, varlık listesi ya da işlemler'}</span></span>
      <button className="btn btn-secondary btn-sm" disabled={demo} onClick={() => setOpen('import')}>İçe aktar</button></div></div></Card>
    <Accounts />
    <Card title="Görünüm"><div className="segmented" role="group" aria-label="Tema">
      {[['system', 'Cihaz gibi'], ['light', 'Açık'], ['dark', 'Koyu']].map(([k, label]) => <button key={k} aria-pressed={theme === k} onClick={() => void setMeta('theme', k)}>{label}</button>)}</div></Card>
    <Version />
    <Card title="Verileri sil"><div className="row-between"><span className="muted">Bu cihazdaki bütün kayıtları siler.</span><button className="btn btn-danger btn-sm" onClick={() => setOpen('clear')}>Sil</button></div></Card>
    {open === 'import' && <ImportDialog onClose={close} />}
    {open === 'transfer' && <TransferDialog onClose={close} />}
    {open === 'backup' && <BackupDialog onClose={close} />}
    {open === 'restore' && <RestoreDialog onClose={close} />}
    {open === 'undo' && <Confirm title="Son yükleme geri alınsın mı?" action="Geri al" onClose={close} onConfirm={async () => { await undoLastLoad(); toast('Yüklemeden önceki kayıtlara dönüldü') }}>Kayıtların dosyayı yüklemeden önceki hâline döner. Yüklemeden sonra yazdıkların ve düzelttiklerin kalır.</Confirm>}
    {open === 'clear' && <Confirm title="Bütün kayıtlar silinsin mi?" action="Hepsini sil" onClose={close} onConfirm={async () => { await clearAll(); toast('Kayıtlar silindi') }}>{linked ? 'Kayıtlar yalnız bu cihazdan silinir ve eşitleme bağlantısı kesilir; diğer cihazlar etkilenmez.' : 'Bu işlem geri alınamaz. Önce yedek almanı öneririm.'}</Confirm>}
  </>
}

function Version() {
  const { status } = useUpdates()
  const text = { idle: '', checking: 'Bakılıyor…', current: 'Güncel', offline: 'İnternet yok', failed: 'Bakılamadı', available: 'Yeni sürüm hazır', applying: 'Güncelleniyor…', reloadNeeded: 'Yeniden açılmalı', unsupported: '' }[status]
  const ready = status === 'available' || status === 'reloadNeeded'
  return <Card title="Sürüm"><div className="row-between"><span className="muted" role="status">{__APP_VERSION__} {text && `· ${text}`}</span>
    <button className="btn btn-secondary btn-sm" disabled={status === 'unsupported' || status === 'checking' || status === 'applying'} onClick={ready ? applyUpdate : checkUpdates}>{ready ? 'Güncelle' : 'Güncelleme ara'}</button></div></Card>
}

function Accounts() {
  const { accounts } = useData()
  const [editing, setEditing] = useState<Account | null>(null)
  const [deleting, setDeleting] = useState<Account | null>(null)
  return <Card title="Hesaplar" action={<button className="btn btn-secondary btn-sm" onClick={() => setEditing({ id: crypto.randomUUID(), name: '', assetClass: 'Diğer', tlShare: null, updatedAt: 0 })}>Hesap ekle</button>}>
    <div className="list">{accounts.map(a => <div className="list-row" key={a.id}><span className="grow">{a.name}<span className="subtle" style={{ display: 'block' }}>{a.assetClass}{a.tlShare !== null && `, %${plain(a.tlShare * 100, 0)} TL`}</span></span>
      <button className="btn btn-ghost btn-sm" aria-label={`${a.name} hesabını düzenle`} onClick={() => setEditing(a)}>Düzenle</button><button className="btn btn-ghost btn-sm" aria-label={`${a.name} hesabını sil`} onClick={() => setDeleting(a)}>Sil</button></div>)}
      {!accounts.length && <p className="muted">Banka, aracı kurum ya da nakit için birer hesap ekle.</p>}</div>
    {editing && <AccountDialog account={editing} onClose={() => setEditing(null)} />}
    {deleting && <Confirm title={`${deleting.name} silinsin mi?`} action="Sil" onClose={() => setDeleting(null)} onConfirm={() => deleteAccount(deleting.id)}>Yalnız hiç kullanılmamış hesap silinebilir.</Confirm>}
  </Card>
}
function AccountDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const [name, setName] = useState(account.name)
  const [assetClass, setAssetClass] = useState(account.assetClass)
  const [share, setShare] = useState(account.tlShare === null ? '' : plain(account.tlShare * 100))
  const { error, busy, run } = useAction()
  const save = () => run(async () => {
    const percent = share.trim() ? parseInput(share) : null
    if (share.trim() && (percent === null || percent < 0 || percent > 100)) throw new Error('TL payı 0 ile 100 arasında olmalı.')
    await saveAccount({ ...account, name: name.trim(), assetClass, tlShare: percent === null ? null : percent / 100, updatedAt: Date.now() })
    onClose()
  })
  return <Dialog title={account.name ? 'Hesabı düzenle' : 'Yeni hesap'} onClose={onClose}>
    <Field label="Ad">{id => <input id={id} className="input" autoFocus value={name} onChange={e => setName(e.target.value)} />}</Field>
    <Field label="Sınıf" hint="Mülk, portföy toplamına ve getiriye girmez">{id => <select id={id} className="select" value={assetClass} onChange={e => setAssetClass(e.target.value)}>{ASSET_CLASSES.map(c => <option key={c}>{c}</option>)}</select>}</Field>
    <Field label="TL payı, %" hint="Hesaptaki varlıkların TL’ye bağlı bölümü">{id => <NumberInput id={id} value={share} onChange={setShare} />}</Field>
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-primary" disabled={busy || !name.trim()} onClick={save}>Kaydet</button></div>
  </Dialog>
}

const KINDS: Record<ImportKind, { name: string; help: string }> = {
  months: { name: 'Aylık tablo', help: 'Portfoy.html klasöründeki portfolio.csv. Her ayın toplamı “Geçmiş toplam” hesabına yazılır.' },
  holdings: { name: 'Varlık listesi', help: 'holdings.csv. Her ürün, seçtiğin günün adedi ve ortalama maliyetiyle devir olarak başlar.' },
  transactions: { name: 'İşlemler', help: 'Numbers dosyasındaki Transactions tablosunun CSV hâli. USD satırında Exchange Rate doluysa USD/TL kuru olarak alınır.' },
}
function ImportDialog({ onClose }: { onClose: () => void }) {
  const data = useData()
  const [kind, setKind] = useState<ImportKind>('months')
  const [format, setFormat] = useState<ImportOptions['format']>('auto')
  const [asOf, setAsOf] = useState('')
  const [text, setText] = useState<string | null>(null)
  const [now] = useState(() => Date.now())
  const { error, busy, run } = useAction()
  const plan = text === null ? null : buildImport(kind, text, { format, asOf, now }, data)
  const count = plan ? plan.transactions.length + plan.months.length : 0
  const period = (s: string) => s.length === 7 ? monthName(s) : dateName(s)
  return <Dialog title="İçe aktar" wide onClose={onClose}>
    <div className="segmented" role="group" aria-label="Dosya türü">{(Object.keys(KINDS) as ImportKind[]).map(k => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{KINDS[k].name}</button>)}</div>
    <p className="muted">{KINDS[kind].help}</p>
    <div className="form-grid">
      {kind === 'holdings' && <Field label="Liste hangi güne ait">{id => <input id={id} type="date" className="input" max={data.today} value={asOf} onChange={e => setAsOf(e.target.value)} />}</Field>}
      <Field label="Sayı biçimi">{id => <select id={id} className="select" value={format} onChange={e => setFormat(e.target.value as ImportOptions['format'])}><option value="auto">Dosyadan anla</option><option value="tr">1.234,56</option><option value="en">1,234.56</option></select>}</Field>
      <Field label="CSV dosyası">{id => <input id={id} type="file" className="input" accept=".csv,text/csv,text/plain" onChange={(e: ChangeEvent<HTMLInputElement>) => { const file = e.target.files?.[0]; if (file) run(async () => setText(await file.text())) }} />}</Field>
    </div>
    {plan && plan.errors.length > 0 && <Notice kind="error"><strong>Dosyada {plan.errors.length} sorun var; hiçbir şey yazılmadı.</strong><ul>{plan.errors.slice(0, 12).map(e => <li key={e}>{e}</li>)}</ul>{plan.errors.length > 12 && `ve ${plan.errors.length - 12} sorun daha`}</Notice>}
    {plan && !plan.errors.length && <div className="card card-flat">
      <strong>{count} yeni {kind === 'months' ? 'ay' : kind === 'holdings' ? 'ürün' : 'işlem'}</strong>{plan.first && plan.last && `, ${plan.first === plan.last ? period(plan.first) : `${period(plan.first)} – ${period(plan.last)}`}`}
      {plan.skipped > 0 && <p>{plan.skipped} kayıt zaten var; onlara dokunulmayacak.</p>}
      {plan.accounts.length > 0 && <p>Yeni hesap: {plan.accounts.map(a => a.name).join(', ')}</p>}
    </div>}
    {error && <Notice kind="error">{error}</Notice>}
    <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
      <button className="btn btn-primary" disabled={busy || !plan || plan.errors.length > 0 || !count} onClick={() => run(async () => { await applyImport(plan!); toast(`${count} kayıt alındı`); onClose() })}>İçe aktar</button></div>
  </Dialog>
}

function BackupDialog({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const { error, busy, run } = useAction()
  const prepare = () => run(async () => {
    if (password !== again) throw new Error('Parolalar aynı değil.')
    setFile(new File([await createBackup(await readAll(), password)], `portfoy-yedek-${localToday()}.json`, { type: 'application/json' }))
  })
  // Paylaşım menüsü dokunuşla aynı anda açılmalı; şifreleme bu yüzden ayrı adımdır.
  const deliver = () => run(async () => {
    if (navigator.canShare?.({ files: [file!] })) {
      try { await navigator.share({ files: [file!] }) }
      catch (e) { if ((e as Error).name === 'AbortError') return; throw e }
    } else {
      const url = URL.createObjectURL(file!)
      const a = document.createElement('a')
      a.href = url; a.download = file!.name; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    }
    await setMeta('backupAt', Date.now())
    toast('Yedek dosyası verildi'); onClose()
  })
  return <Dialog title="Şifreli yedek" onClose={onClose}>
    {file ? <><p>Yedek hazır. Dosyalar’a ya da iCloud Drive’a kaydedebilir, Mac’ine AirDrop ile gönderebilirsin.</p>{error && <Notice kind="error">{error}</Notice>}
      <button className="btn btn-primary btn-block" disabled={busy} onClick={deliver}>Yedeği kaydet</button></>
      : <form className="stack" onSubmit={e => { e.preventDefault(); prepare() }}>
        <Notice>Parola hiçbir yerde saklanmaz. Unutursan bu yedek açılamaz.</Notice>
        <Field label="Parola" hint={`En az ${MIN_PASSWORD} karakter`}>{id => <input id={id} className="input" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />}</Field>
        <Field label="Parola, yeniden">{id => <input id={id} className="input" type="password" autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} />}</Field>
        {error && <Notice kind="error">{error}</Notice>}
        <button className="btn btn-primary btn-block" disabled={busy || password.length < MIN_PASSWORD}>{busy ? 'Şifreleniyor…' : 'Yedeği hazırla'}</button>
      </form>}
  </Dialog>
}

function RestoreDialog({ onClose }: { onClose: () => void }) {
  const current = useData()
  const linked = useLiveQuery(() => db.sync.count()) === 1
  const [text, setText] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [found, setFound] = useState<{ data: Data; createdAt: number } | null>(null)
  const { error, busy, run } = useAction()
  const has = current.months.length + current.transactions.length > 0
  return <Dialog title="Yedekten geri yükle" onClose={onClose}>
    {found ? <>
      <p>{dateName(localToday(new Date(found.createdAt)))} tarihli yedekte {found.data.months.length} ay, {found.data.transactions.length} işlem ve {found.data.assets.length} ürün var.</p>
      {has && <Notice>Bu cihazdaki {current.months.length} ay ve {current.transactions.length} işlem silinip yerine yedek konacak.{linked && ' Eşitleme açık olduğu için diğer cihazlarda da öyle olur.'}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="actions"><button className="btn btn-secondary" onClick={onClose}>Vazgeç</button>
        <button className={'btn ' + (has ? 'btn-danger' : 'btn-primary')} disabled={busy} onClick={() => run(async () => { await replaceAll(found.data, { backupAt: found.createdAt }); toast('Yedek geri yüklendi'); onClose() })}>{has ? 'Yerine koy' : 'Geri yükle'}</button></div>
    </> : <form className="stack" onSubmit={e => { e.preventDefault(); run(async () => setFound(await openBackup(text!, password))) }}>
      <Field label="Yedek dosyası">{id => <input id={id} type="file" className="input" accept=".json,application/json" onChange={e => { const file = e.target.files?.[0]; if (file) run(async () => setText(await file.text())) }} />}</Field>
      <Field label="Parola">{id => <input id={id} className="input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />}</Field>
      {error && <Notice kind="error">{error}</Notice>}
      <button className="btn btn-primary btn-block" disabled={busy || !text || !password}>{busy ? 'Açılıyor…' : 'Yedeği aç'}</button>
    </form>}
  </Dialog>
}
