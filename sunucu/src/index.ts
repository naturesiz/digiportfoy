import { DurableObject } from 'cloudflare:workers'

/**
 * Şifreli kayıt deposu. Sunucu içeriği okuyamaz: kayıt kimliği HMAC, gövdesi AES-GCM'dir ve anahtar buraya hiç gelmez.
 * Her kasa ayrı bir Durable Object'tir. Yazma, istemci en son sürümü gördüyse kabul edilir; birleştirme cihazda yapılır.
 */
interface Env { VAULTS: DurableObjectNamespace<Vault>; ALLOWED_ORIGIN: string }

const PAGE = 200
const MAX_BODY = 4_000_000
const MAX_DATA = 400_000
const MAX_RECORDS = 50_000
const PROTOCOL = 'portfoy'

const json = (body: unknown, status = 200) => Response.json(body, { status })
const sha256 = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))

export default {
  async fetch(request, env): Promise<Response> {
    const origin = request.headers.get('Origin')
    if (env.ALLOWED_ORIGIN !== '*' && origin !== env.ALLOWED_ORIGIN) return json({ error: 'origin' }, 403)
    const cors = {
      'Access-Control-Allow-Origin': origin ?? '*', Vary: 'Origin', 'Cache-Control': 'no-store',
      'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400',
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    const match = /^\/v1\/([0-9a-f]{32})(?:\/(changes|live))?$/.exec(new URL(request.url).pathname)
    if (!match) return new Response(null, { status: 404, headers: cors })
    if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY) return json({ error: 'size' }, 413)
    const response = await env.VAULTS.get(env.VAULTS.idFromName(match[1]!)).fetch(request)
    if (response.webSocket) return response
    const copy = new Response(response.body, response)
    for (const [key, value] of Object.entries(cors)) copy.headers.set(key, value)
    return copy
  },
} satisfies ExportedHandler<Env>

export class Vault extends DurableObject<Env> {
  private readonly sql = this.ctx.storage.sql

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  private exists() {
    return this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'records'").toArray().length > 0
  }
  private head() {
    return this.sql.exec<{ head: number }>('SELECT COALESCE(MAX(seq), 0) AS head FROM records').one().head
  }
  private async allowed(token: string | undefined) {
    if (!token) return false
    const stored = new Uint8Array(this.sql.exec<{ token: ArrayBuffer }>('SELECT token FROM owner').one().token)
    return crypto.subtle.timingSafeEqual(stored, await sha256(token))
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const live = url.pathname.endsWith('/live')
    const token = live
      ? request.headers.get('Sec-WebSocket-Protocol')?.split(',').map(s => s.trim()).find(s => s !== PROTOCOL)
      : request.headers.get('Authorization')?.replace(/^Bearer /, '')

    if (request.method === 'PUT') {
      if (!token || !/^[0-9a-f]{64}$/.test(token)) return json({ error: 'token' }, 400)
      const hash = await sha256(token)
      if (!this.exists()) {
        this.ctx.storage.transactionSync(() => {
          this.sql.exec('CREATE TABLE owner (token BLOB NOT NULL)')
          this.sql.exec('INSERT INTO owner VALUES (?)', hash.buffer)
          this.sql.exec('CREATE TABLE records (id TEXT PRIMARY KEY, seq INTEGER NOT NULL UNIQUE, data TEXT NOT NULL) WITHOUT ROWID')
        })
      }
      return await this.allowed(token) ? json({ head: this.head() }) : json({ error: 'token' }, 403)
    }
    if (!this.exists()) return json({ error: 'missing' }, 404)
    if (!await this.allowed(token)) return json({ error: 'token' }, 403)

    if (live) {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'upgrade' }, 426)
      const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
      this.ctx.acceptWebSocket(server)
      server.send(String(this.head()))
      return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': PROTOCOL } })
    }
    if (request.method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? 0)
      if (!Number.isSafeInteger(since) || since < 0) return json({ error: 'since' }, 400)
      const records = this.sql.exec('SELECT id, seq, data FROM records WHERE seq > ? ORDER BY seq LIMIT ?', since, PAGE).toArray()
      return json({ head: this.head(), records })
    }
    if (request.method === 'POST') return this.push(await request.json().catch(() => null))
    if (request.method === 'DELETE') {
      for (const socket of this.ctx.getWebSockets()) socket.close(4404, 'deleted')
      await this.ctx.storage.deleteAll()
      return json({})
    }
    return json({ error: 'method' }, 405)
  }

  private push(body: unknown): Response {
    const { since, records } = (body ?? {}) as { since?: unknown; records?: unknown }
    const valid = Array.isArray(records) && records.length > 0 && records.length <= PAGE
      && records.every(r => /^[0-9a-f]{64}$/.test(String(r?.id)) && typeof r.data === 'string' && r.data.length <= MAX_DATA)
    if (!valid) return json({ error: 'records' }, 400)
    const start = this.head()
    if (since !== start) return json({ error: 'behind', head: start }, 409)
    const total = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM records').one().n
    if (total + records.length > MAX_RECORDS) return json({ error: 'full' }, 413)
    let seq = start
    this.ctx.storage.transactionSync(() => {
      for (const r of records as Array<{ id: string; data: string }>) {
        this.sql.exec('INSERT INTO records VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET seq = excluded.seq, data = excluded.data', r.id, ++seq, r.data)
      }
    })
    for (const socket of this.ctx.getWebSockets()) try { socket.send(String(seq)) } catch { /* Kapanmış bağlantı. */ }
    return json({ head: seq })
  }

  override webSocketClose(socket: WebSocket, code: number) { try { socket.close(code === 1005 || code === 1006 ? 1000 : code) } catch { /* Zaten kapalı. */ } }
}
