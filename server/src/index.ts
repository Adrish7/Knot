import { DurableObject } from 'cloudflare:workers'
import { sendPush, createVapidKeys, type Subscription, type VapidKeys } from './push'

// Where Knot's devices leave changes for each other. It keeps a numbered log of sealed parcels and
// hands them out to whoever asks for what came after a number they already have. It can't open the
// parcels: the key never leaves the devices. It also holds sealed reminders and sends each one to the
// phone at its time, so they arrive with the Mac asleep; their times are the one thing it can read.

export interface Env {
  MAILBOX: DurableObjectNamespace<Mailbox>
  ASSETS: Fetcher
  TOKEN_HASH?: string // SHA-256 of the one password it accepts, set when it is deployed
  TEST_PUSH?: string // the tests' stand-in for Apple's push service
}

const MAX_PARCEL = 1_500_000
const MAX_BODY = 24_000_000

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    // Sockets can't carry headers from a browser, so theirs comes as a second protocol name.
    const offered = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map((item) => item.trim()) ?? []
    const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? offered.find((item) => item.startsWith('token.'))?.slice(6)
    if (!env.TOKEN_HASH || !token || !(await matches(token, env.TOKEN_HASH))) return json({ error: 'unauthorized' }, 401)
    if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY) return json({ error: 'too large' }, 413)
    const response = await env.MAILBOX.getByName('knot').fetch(request)
    if (response.webSocket) return response
    const open = new Response(response.body, response)
    for (const [name, value] of Object.entries(cors)) open.headers.set(name, value)
    return open
  },
} satisfies ExportedHandler<Env>

// The Mac app isn't on the server's own address, so it needs to be let in by name. The password is
// what protects the data, not where a request comes from.
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Max-Age': '86400' }

async function matches(token: string, expected: string) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  const wanted = Uint8Array.from(expected.match(/../g) ?? [], (byte) => parseInt(byte, 16))
  return wanted.length === hash.length && crypto.subtle.timingSafeEqual(hash, wanted)
}

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { ...cors, 'Cache-Control': 'no-store' } })
}

type Reminder = { id: string; at: number; body: string }

export class Mailbox extends DurableObject<Env> {
  private readonly sql: SqlStorage

  constructor(state: DurableObjectState, env: Env) {
    super(state, env)
    this.sql = state.storage.sql
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS parcels (number INTEGER PRIMARY KEY AUTOINCREMENT, body BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS base (part INTEGER PRIMARY KEY, body BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS reminders (id TEXT PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS subscriptions (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL);
    `)
    // Tells the devices when they are talking to a mailbox that has lost or never had their changes.
    if (!this.get('epoch')) this.set('epoch', crypto.randomUUID())
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  private get(name: string) { return this.sql.exec<{ value: string }>('SELECT value FROM meta WHERE name = ?', name).toArray()[0]?.value ?? null }
  private set(name: string, value: string) { this.sql.exec('INSERT INTO meta VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', name, value) }

  private get covers() { return Number(this.get('covers') ?? 0) }
  private get last() { return Math.max(this.covers, this.sql.exec<{ last: number | null }>('SELECT MAX(number) AS last FROM parcels').one().last ?? 0) }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    try {
      switch (`${request.method} ${url.pathname}`) {
        case 'GET /api/live': return this.live(request)
        case 'GET /api/changes': return this.changes(Number(url.searchParams.get('after') ?? 0), url.searchParams.get('epoch'))
        case 'POST /api/changes': return this.add(await request.json())
        case 'PUT /api/base': return this.replaceBase(await request.json())
        case 'PUT /api/reminders': return await this.setReminders(await request.json())
        case 'GET /api/push': return json({ key: (await this.vapid()).publicKey })
        case 'POST /api/push': this.set('address', url.origin); return this.subscribe(await request.json())
        case 'DELETE /api/push': return this.unsubscribe(await request.json())
      }
      return json({ error: 'not found' }, 404)
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof BadRequest) return json({ error: 'bad request' }, 400)
      throw error
    }
  }

  // ----- Changes

  // A socket carries no changes, only word that there are new ones; they are fetched the usual way.
  private live(request: Request) {
    if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected a websocket' }, 426)
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    server.send(String(this.last))
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'knot' } })
  }
  webSocketMessage() {}
  webSocketClose(socket: WebSocket, code: number) { try { socket.close(code === 1005 || code === 1006 ? 1000 : code) } catch { /* already closed */ } }

  private changes(after: number, epoch: string | null) {
    const current = this.get('epoch')!
    const { covers, last } = this
    const from = epoch === current && Number.isInteger(after) && after >= 0 && after <= last ? after : 0
    const parcels: string[] = []
    if (from < covers) for (const row of this.sql.exec<{ body: ArrayBuffer }>('SELECT body FROM base ORDER BY part')) parcels.push(toBase64(row.body))
    let loose = 0
    for (const row of this.sql.exec<{ body: ArrayBuffer }>('SELECT body FROM parcels WHERE number > ? ORDER BY number', Math.max(from, covers))) { parcels.push(toBase64(row.body)); loose += 1 }
    const held = this.sql.exec<{ count: number; bytes: number | null }>('SELECT COUNT(*) AS count, SUM(LENGTH(body)) AS bytes FROM parcels').one()
    return json({ epoch: current, last, parcels, loose, held: { count: held.count, bytes: held.bytes ?? 0 } })
  }

  private add(body: unknown) {
    const parcels = parcelsOf(body)
    const before = this.last
    this.ctx.storage.transactionSync(() => { for (const parcel of parcels) this.sql.exec('INSERT INTO parcels (body) VALUES (?)', parcel) })
    const { last } = this
    for (const socket of this.ctx.getWebSockets()) { try { socket.send(String(last)) } catch { /* closing */ } }
    return json({ epoch: this.get('epoch'), before, last })
  }

  // Once the log is long, a device that has all of it hands in the sum: one set of parcels that takes
  // the place of every one up to `covers`.
  private replaceBase(body: unknown) {
    const { covers, epoch } = body as { covers: unknown; epoch: unknown }
    const parcels = parcelsOf(body)
    if (typeof covers !== 'number' || !Number.isInteger(covers)) throw new BadRequest()
    if (epoch !== this.get('epoch') || covers <= this.covers || covers > this.last || parcels.length === 0) return json({ replaced: false })
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM base')
      parcels.forEach((parcel, part) => this.sql.exec('INSERT INTO base VALUES (?, ?)', part, parcel))
      this.sql.exec('DELETE FROM parcels WHERE number <= ?', covers)
      this.set('covers', String(covers))
    })
    return json({ replaced: true })
  }

  // ----- Reminders

  // The devices send the whole list of what is still to come each time it changes. `known` is how far
  // the sender had read, so a device that is behind can't put back an older list.
  private async setReminders(body: unknown) {
    const { reminders, known, epoch } = body as { reminders: Reminder[]; known: unknown; epoch: unknown }
    if (!Array.isArray(reminders) || reminders.length > 2000 || typeof known !== 'number') throw new BadRequest()
    for (const item of reminders) if (typeof item?.id !== 'string' || typeof item.at !== 'number' || !Number.isFinite(item.at) || typeof item.body !== 'string' || item.body.length > 3000) throw new BadRequest()
    if (epoch !== this.get('epoch') || known < Number(this.get('reminders') ?? 0)) return json({ set: false })
    await this.sendDue()
    const now = Date.now()
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM reminders')
      for (const item of reminders) if (item.at > now) this.sql.exec('INSERT OR REPLACE INTO reminders VALUES (?, ?, ?)', item.id, Math.round(item.at), item.body)
      this.set('reminders', String(known))
    })
    await this.setNextAlarm()
    return json({ set: true })
  }

  async alarm() {
    await this.sendDue()
    await this.setNextAlarm()
  }

  private async setNextAlarm() {
    const next = this.sql.exec<{ at: number | null }>('SELECT MIN(at) AS at FROM reminders').one().at
    if (next === null) await this.ctx.storage.deleteAlarm()
    else await this.ctx.storage.setAlarm(next)
  }

  private async sendDue() {
    // Taken off the list before sending, so a reminder can be missed but never repeated without end.
    const due = this.ctx.storage.transactionSync(() => {
      const rows = this.sql.exec<Reminder>('SELECT id, at, body FROM reminders WHERE at <= ? ORDER BY at', Date.now()).toArray()
      for (const row of rows) this.sql.exec('DELETE FROM reminders WHERE id = ?', row.id)
      return rows
    })
    if (due.length === 0) return
    const subscriptions = this.sql.exec<Subscription>('SELECT endpoint, p256dh, auth FROM subscriptions').toArray()
    if (subscriptions.length === 0) return
    const vapid = await this.vapid()
    await Promise.all(due.flatMap((item) => subscriptions.map(async (subscription) => {
      const status = await sendPush(subscription, item.body, vapid, this.get('address') ?? 'https://workers.dev', this.env.TEST_PUSH).catch(() => 0)
      if (status === 404 || status === 410) this.sql.exec('DELETE FROM subscriptions WHERE endpoint = ?', subscription.endpoint)
      else if (status < 200 || status >= 300) console.error('A reminder could not be sent:', status)
    })))
  }

  private async vapid(): Promise<VapidKeys> {
    const saved = this.get('vapid')
    if (saved) return JSON.parse(saved) as VapidKeys
    const keys = await createVapidKeys()
    const raced = this.get('vapid')
    if (raced) return JSON.parse(raced) as VapidKeys
    this.set('vapid', JSON.stringify(keys))
    return keys
  }

  private subscribe(body: unknown) {
    const { endpoint, keys } = body as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }
    if (typeof endpoint !== 'string' || !endpoint.startsWith('https://') || endpoint.length > 2000 || typeof keys?.p256dh !== 'string' || typeof keys.auth !== 'string') throw new BadRequest()
    this.sql.exec('INSERT INTO subscriptions VALUES (?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth', endpoint, keys.p256dh, keys.auth)
    return json({ subscribed: true })
  }

  private unsubscribe(body: unknown) {
    const { endpoint } = body as { endpoint?: unknown }
    if (typeof endpoint !== 'string') throw new BadRequest()
    this.sql.exec('DELETE FROM subscriptions WHERE endpoint = ?', endpoint)
    return json({ subscribed: false })
  }
}

class BadRequest extends Error {}

function parcelsOf(body: unknown): Uint8Array[] {
  const parcels = (body as { parcels?: unknown })?.parcels
  if (!Array.isArray(parcels)) throw new BadRequest()
  return parcels.map((parcel) => {
    if (typeof parcel !== 'string' || parcel.length > MAX_PARCEL * 1.34) throw new BadRequest()
    try { return Uint8Array.from(atob(parcel), (character) => character.charCodeAt(0)) } catch { throw new BadRequest() }
  })
}

function toBase64(body: ArrayBuffer) {
  const bytes = new Uint8Array(body)
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(binary)
}
