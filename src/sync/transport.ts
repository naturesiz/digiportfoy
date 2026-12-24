import { z } from 'zod'
import type { Keys } from './keys'

export interface Sealed { id: string; data: string }
export interface Changes { head: number; records: Array<Sealed & { seq: number }> }
export interface Transport {
  create(): Promise<void>
  /** `since` sonrasındaki kayıtlar, sırayla ve sayfa sayfa. */
  pull(since: number): Promise<Changes>
  /** Sunucuda `since` sonrası değişiklik varsa hiçbir şey yazmaz, null döner. */
  push(since: number, records: Sealed[]): Promise<number | null>
  remove(): Promise<void>
}

/** İnternet yok ya da sunucuya ulaşılamıyor: sonra yeniden denenir. */
export class OfflineError extends Error {}
/** Bu kodla açılmış bir kasa yok ya da silinmiş. */
export class MissingError extends Error {}

const head = z.number().int().nonnegative()
const changesSchema = z.object({ head, records: z.array(z.object({ id: z.string(), seq: head, data: z.string() })) })

export function httpTransport(base: string, keys: Keys): Transport {
  async function call(method: string, path = '', body?: unknown) {
    let response: Response
    try {
      response = await fetch(`${base}/v1/${keys.vault}${path}`, {
        method, headers: { Authorization: 'Bearer ' + keys.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20_000),
      })
    } catch { throw new OfflineError('İnternet yok ya da eşitleme sunucusuna ulaşılamıyor.') }
    if (response.status === 404) throw new MissingError('Bu kodla açılmış bir eşitleme bulunamadı.')
    if (response.status === 413) throw new Error('Eşitleme alanı doldu.')
    if (response.status === 429 || response.status >= 500) throw new OfflineError('Eşitleme sunucusu şu an yanıt vermiyor.')
    if (!response.ok && response.status !== 409) throw new Error(`Eşitleme sunucusu isteği kabul etmedi (${response.status}).`)
    return { status: response.status, json: await response.json() as unknown }
  }
  return {
    async create() { await call('PUT') },
    async pull(since) { return changesSchema.parse((await call('GET', '/changes?since=' + since)).json) },
    async push(since, records) {
      const { status, json } = await call('POST', '/changes', { since, records })
      return status === 409 ? null : z.object({ head }).parse(json).head
    },
    async remove() { await call('DELETE') },
  }
}

/** Başka cihaz yazınca haber verir. Bağlantı koparsa artan aralıklarla yeniden kurar. */
export function listen(base: string, keys: Keys, onHead: (head: number) => void): () => void {
  let socket: WebSocket | undefined, retry: ReturnType<typeof setTimeout> | undefined, wait = 1000, stopped = false
  let answered = true
  const connect = () => {
    if (stopped || !navigator.onLine) return
    answered = true
    socket = new WebSocket(`${base.replace(/^http/, 'ws')}/v1/${keys.vault}/live`, ['portfoy', keys.token])
    socket.onmessage = e => { answered = true; wait = 1000; if (e.data !== 'pong') onHead(Number(e.data)) }
    // 4404: çevrimiçi kopya başka cihazdan silindi; durum hemen öğrenilsin.
    socket.onclose = e => { if (!stopped) { if (e.code === 4404) onHead(-1); clearTimeout(retry); retry = setTimeout(connect, wait); wait = Math.min(wait * 2, 60_000) } }
  }
  // iPad uyuyunca bağlantı sessizce ölebilir; yanıt gelmeyen bağlantı kapatılıp yeniden kurulur.
  const beat = setInterval(() => {
    if (socket?.readyState !== WebSocket.OPEN) return
    if (!answered) { socket.close(); return }
    answered = false; socket.send('ping')
  }, 25_000)
  const wake = () => { if (document.visibilityState === 'visible' && (!socket || socket.readyState > WebSocket.OPEN)) { clearTimeout(retry); wait = 1000; connect() } }
  addEventListener('online', wake); document.addEventListener('visibilitychange', wake)
  connect()
  return () => { stopped = true; clearInterval(beat); clearTimeout(retry); removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake); socket?.close() }
}
