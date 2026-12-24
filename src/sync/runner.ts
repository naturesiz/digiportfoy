import { liveQuery } from 'dexie'
import { create } from 'zustand'
import { db } from '../db/db'
import { joinLink, pending, startLink, syncOnce, unlink } from './engine'
import { deriveKeys, type Keys } from './keys'
import { httpTransport, listen, MissingError, OfflineError } from './transport'

/** Eşitleme sunucusunun adresi derlemede verilir; boşsa eşitleme kapalıdır. */
export const SYNC_URL = (import.meta.env.VITE_SYNC_URL as string | undefined)?.replace(/\/$/, '') ?? ''

type Status = 'idle' | 'syncing' | 'synced' | 'offline' | 'missing' | 'failed'
export const useSync = create<{ status: Status; error: string | null; at: number | null }>(() => ({ status: 'idle', error: null, at: null }))

const connect = (keys: Keys) => httpTransport(SYNC_URL, keys)
export const start = () => startLink(connect)
export const join = (code: string) => joinLink(code, connect)
export async function leave(removeOnline: boolean) {
  const link = await db.sync.get('link')
  if (link && removeOnline) try { await connect(await deriveKeys(link.code)).remove() } catch (e) { if (!(e instanceof MissingError)) throw e }
  await unlink()
}

/** Aynı cihazda açık iki pencere aynı anda eşitlemesin. */
const exclusive = (work: () => Promise<void>) => navigator.locks ? navigator.locks.request('portfoy-esitleme', work) : work()

async function run(code: string, signal: AbortSignal) {
  const keys = await deriveKeys(code)
  if (signal.aborted) return
  const transport = connect(keys)
  let busy = false, again = false, timer: ReturnType<typeof setTimeout> | undefined
  const sync = async () => {
    if (busy) { again = true; return }
    busy = true; clearTimeout(timer)
    useSync.setState({ status: 'syncing' })
    try {
      do { again = false; await exclusive(() => syncOnce(transport, keys)) } while (again && !signal.aborted)
      if (!signal.aborted) useSync.setState({ status: 'synced', error: null, at: Date.now() })
    } catch (e) {
      if (signal.aborted) return
      const offline = e instanceof OfflineError
      useSync.setState({ status: offline ? 'offline' : e instanceof MissingError ? 'missing' : 'failed', error: e instanceof Error ? e.message : 'Eşitleme yapılamadı.' })
      if (offline) timer = setTimeout(() => void sync(), 30_000)
    } finally { busy = false }
  }
  // Bir ekran birkaç kaydı art arda yazabilir; kısa süre beklenip birlikte gönderilir.
  let soon: ReturnType<typeof setTimeout> | undefined
  const local = liveQuery(async () => (await pending()).length).subscribe(count => {
    clearTimeout(soon)
    if (count && !busy) soon = setTimeout(() => void sync(), 300)
    else if (count) again = true
  })
  const stop = listen(SYNC_URL, keys, async head => { if (useSync.getState().status !== 'synced' || (await db.sync.get('link'))?.cursor !== head) void sync() })
  const wake = () => { if (document.visibilityState === 'visible') void sync() }
  addEventListener('online', wake); document.addEventListener('visibilitychange', wake)
  signal.addEventListener('abort', () => {
    clearTimeout(timer); clearTimeout(soon); local.unsubscribe(); stop()
    removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake)
    useSync.setState({ status: 'idle', error: null, at: null })
  })
  void sync()
}

/** Bağlantı kurulunca eşitler, kesilince durur. */
export function startSync(): () => void {
  if (!SYNC_URL) return () => {}
  let running: AbortController | undefined, active: string | undefined
  const link = liveQuery(async () => (await db.sync.get('link'))?.code).subscribe(code => {
    if (code === active) return
    active = code; running?.abort()
    if (code) { running = new AbortController(); void run(code, running.signal) }
  })
  return () => { link.unsubscribe(); running?.abort(); active = undefined }
}
