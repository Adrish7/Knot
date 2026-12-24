import { firstNote } from '../page'
import { Replica, type Change, type SavedReplica } from './replica'
import { fromBase64Url, isSecret, keysFrom, toBase64Url, type Keys } from './secret'
import type { KnotData } from '../types'

// Keeps this device and the mailbox on the server in step: fetches what is new, folds it in, sends
// what was changed here. A socket says when there is something to fetch, so a change on one device
// shows on the other at once; without a connection everything waits in the record and goes later.

export interface SyncConfig { server: string; secret: string }

export interface SavedSync {
  version: 1
  replica: SavedReplica
  space: string | null // which mailbox the numbers below belong to
  cursor: number
  epoch: string | null
  reminders: string
}

export type SyncPhase = 'syncing' | 'synced' | 'offline' | 'refused' | 'failed'
export interface SyncStatus { phase: SyncPhase; at: number | null } // `at`: when everything was last in step

interface Options {
  config: SyncConfig
  saved: SavedSync | null
  getData: () => KnotData
  setData: (data: KnotData) => void
  onStatus: (status: SyncStatus) => void
  onRecord: () => void // the record changed and should be saved
}

const CHANGES_PER_PARCEL = 4000
const FOLD_AFTER = { count: 200, bytes: 2_000_000 }
const RETRY = [2_000, 5_000, 15_000, 30_000, 60_000]
const SEND_AFTER = 300

export function isSyncConfig(value: unknown): value is SyncConfig {
  const config = value as Partial<SyncConfig> | null
  if (typeof config?.server !== 'string' || !isSecret(config.secret)) return false
  try {
    const { protocol, hostname } = new URL(config.server)
    return protocol === 'https:' || (protocol === 'http:' && (hostname === '127.0.0.1' || hostname === 'localhost'))
  } catch { return false }
}

export const newDevice = () => toBase64Url(crypto.getRandomValues(new Uint8Array(6)))

class Refused extends Error {}

export class SyncClient {
  readonly replica: Replica
  private keys: Keys | null = null
  private space: string | null
  private cursor: number
  private epoch: string | null
  private reminders: string
  private status: SyncStatus = { phase: 'syncing', at: null }
  private running: Promise<void> | null = null
  private again = false
  private failures = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private socket: WebSocket | null = null
  private heard = 0
  private announced = 0 // the newest number the socket has mentioned
  private heartbeat: ReturnType<typeof setInterval> | undefined
  private stopped = false

  constructor(private readonly options: Options) {
    const { saved } = options
    this.replica = saved ? Replica.load(saved.replica) : new Replica(newDevice())
    this.space = saved?.space ?? null
    this.cursor = saved?.cursor ?? 0
    this.epoch = saved?.epoch ?? null
    this.reminders = saved?.reminders ?? ''
  }

  // Notes what has changed here. The first time, everything there is counts as from before syncing.
  observe() {
    return this.replica.observe(this.options.getData(), this.replica.isEmpty)
  }

  record(): SavedSync {
    this.observe()
    return { version: 1, replica: this.replica.save(), space: this.space, cursor: this.cursor, epoch: this.epoch, reminders: this.reminders }
  }

  async start() {
    this.observe()
    this.keys = await keysFrom(this.options.config.secret)
    const space = toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${this.options.config.server} ${this.keys.token}`)))).slice(0, 16)
    if (this.stopped) return
    if (this.space !== space) {
      // A different mailbox from last time: it needs all of it.
      if (this.space !== null) this.replica.resendEverything()
      this.space = space
      this.cursor = 0
      this.epoch = null
      this.reminders = ''
    }
    window.addEventListener('online', this.wake)
    window.addEventListener('offline', this.lost)
    window.addEventListener('focus', this.wake)
    document.addEventListener('visibilitychange', this.visibility)
    this.heartbeat = setInterval(this.beat, 25_000)
    this.listen()
    await this.sync()
  }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
    clearInterval(this.heartbeat)
    window.removeEventListener('online', this.wake)
    window.removeEventListener('offline', this.lost)
    window.removeEventListener('focus', this.wake)
    document.removeEventListener('visibilitychange', this.visibility)
    const { socket } = this
    this.socket = null
    socket?.close()
  }

  // The user changed something; it goes once they pause for a moment.
  changed() {
    if (!this.stopped && this.keys) this.later(SEND_AFTER)
  }

  // One round at a time; asking during a round gets another one after it.
  sync = (): Promise<void> => {
    if (this.stopped || !this.keys) return Promise.resolve()
    if (this.running) { this.again = true; return this.running }
    clearTimeout(this.timer)
    this.running = (async () => {
      try {
        do {
          this.again = false
          this.announced = 0
          await this.round(this.keys!)
        } while ((this.again || this.announced > this.cursor) && !this.stopped)
        this.failures = 0
        this.report('synced')
      } catch (error) {
        if (this.stopped) return
        const refused = error instanceof Refused
        if (!refused && !(error instanceof TypeError)) console.error('Could not sync:', error)
        this.report(refused ? 'refused' : error instanceof TypeError || !navigator.onLine ? 'offline' : 'failed')
        this.later(RETRY[Math.min(this.failures, RETRY.length - 1)])
        this.failures += 1
      } finally {
        this.running = null
      }
    })()
    return this.running
  }

  // ----- One round

  private async round(keys: Keys) {
    const { replica } = this
    if (this.status.phase !== 'synced') this.report('syncing')

    const news = await this.ask<{ epoch: string; last: number; parcels: string[]; held: { count: number; bytes: number } }>('GET', `changes?after=${this.cursor}&epoch=${this.epoch ?? ''}`)
    const changes = (await Promise.all(news.parcels.map(async (parcel) => await keys.open(fromBase64Url(parcel)) as Change[]))).flat()
    if (this.stopped) return
    // From here to setData nothing waits, so no edit can slip in between.
    this.observe()
    if (this.epoch !== null && this.epoch !== news.epoch) { replica.resendEverything(); this.reminders = '' }
    const merged = replica.merge(changes)
    if (merged) this.options.setData(merged)
    const moved = this.cursor !== news.last || this.epoch !== news.epoch
    this.cursor = news.last
    this.epoch = news.epoch
    if (merged || moved) this.options.onRecord()

    const pending = replica.pending()
    if (pending.length > 0) {
      const parcels: string[] = []
      for (let index = 0; index < pending.length; index += CHANGES_PER_PARCEL) parcels.push(toBase64Url(await keys.seal(pending.slice(index, index + CHANGES_PER_PARCEL))))
      const sent = await this.ask<{ epoch: string; before: number; last: number }>('POST', 'changes', { parcels: parcels.map(standard) })
      if (sent.epoch === this.epoch) {
        replica.sent(pending)
        // Nothing came in between, so there is no need to fetch back what was just sent.
        if (sent.before === this.cursor) this.cursor = sent.last
        else this.again = true
      } else this.again = true
      this.options.onRecord()
    }

    if (this.again) return
    await this.sendReminders(keys)
    if (news.held.count > FOLD_AFTER.count || news.held.bytes > FOLD_AFTER.bytes) await this.fold(keys)
  }

  // Hands in the whole record in place of a long log, so a new device has less to fetch.
  private async fold(keys: Keys) {
    const { cursor: covers, epoch } = this
    const everything = this.replica.everything()
    const parcels: string[] = []
    for (let index = 0; index < everything.length; index += CHANGES_PER_PARCEL) parcels.push(toBase64Url(await keys.seal(everything.slice(index, index + CHANGES_PER_PARCEL))))
    await this.ask('PUT', 'base', { covers, epoch, parcels: parcels.map(standard) })
  }

  private async sendReminders(keys: Keys) {
    const { cursor: known, epoch } = this
    const now = Date.now()
    const due = this.options.getData().tasks
      .filter((task) => !task.completed && task.reminderAt && Date.parse(task.reminderAt) > now)
      .map((task) => ({ id: task.id, at: Date.parse(task.reminderAt!), title: task.title, body: firstNote(task).slice(0, 300) }))
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
      .slice(0, 1000)
    const list = JSON.stringify(due)
    if (list === (this.reminders || '[]')) return
    const reminders = await Promise.all(due.map(async (item) => ({ id: item.id, at: item.at, body: toBase64Url(await keys.seal({ task: item.id, title: item.title.slice(0, 300), body: item.body })) })))
    const { set } = await this.ask<{ set: boolean }>('PUT', 'reminders', { reminders, known, epoch })
    if (!set) return
    this.reminders = list
    this.options.onRecord()
  }

  private async ask<T>(method: string, path: string, body?: unknown): Promise<T> {
    const text = body === undefined ? undefined : JSON.stringify(body)
    const response = await fetch(new URL(`/api/${path}`, this.options.config.server), {
      method,
      headers: { Authorization: `Bearer ${this.keys!.token}`, ...(text === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: text,
      cache: 'no-store',
      // Lets the last change through while the phone is putting the app away.
      keepalive: text !== undefined && text.length < 60_000,
      signal: AbortSignal.timeout(30_000),
    }).catch((error: unknown) => { throw error instanceof DOMException ? new TypeError('No answer from the server') : error })
    if (response.status === 401) throw new Refused()
    if (!response.ok) throw new Error(`The server answered ${response.status}`)
    return await response.json() as T
  }

  // For the phone's notification settings.
  request<T>(method: string, path: string, body?: unknown) { return this.ask<T>(method, path, body) }

  // ----- Hearing about changes

  private listen() {
    if (this.stopped || !this.keys || this.socket || !navigator.onLine) return
    const url = new URL('/api/live', this.options.config.server)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(url, ['knot', `token.${this.keys.token}`])
    this.socket = socket
    this.heard = Date.now()
    socket.onmessage = (event) => {
      this.heard = Date.now()
      if (event.data === 'pong') return
      this.announced = Number(event.data)
      if (!this.running && this.announced !== this.cursor) void this.sync()
    }
    socket.onclose = () => { if (this.socket === socket) this.socket = null }
  }

  // A connection can die without a word (sleep, a change of network), so it has to keep answering.
  private beat = () => {
    if (document.visibilityState === 'hidden' && !window.knot) return
    if (this.socket && Date.now() - this.heard > 60_000) { const { socket } = this; this.socket = null; socket.close() }
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send('ping')
    else if (!this.socket) { this.listen(); void this.sync() }
  }

  private wake = () => { this.failures = 0; if (this.socket && this.socket.readyState > WebSocket.OPEN) this.socket = null; this.listen(); void this.sync() }
  private lost = () => this.report('offline')
  private visibility = () => { if (document.visibilityState === 'visible') this.wake(); else if (this.replica.hasPending || this.observe()) void this.sync() }

  private later(delay: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(this.sync, delay)
  }

  private report(phase: SyncPhase) {
    if (this.stopped) return
    const at = phase === 'synced' ? Date.now() : this.status.at
    if (phase === this.status.phase && phase !== 'synced') return
    this.status = { phase, at }
    this.options.onStatus(this.status)
  }
}

// The server reads ordinary base64.
function standard(value: string) {
  const text = value.replace(/-/g, '+').replace(/_/g, '/')
  return text + '='.repeat((4 - text.length % 4) % 4)
}
