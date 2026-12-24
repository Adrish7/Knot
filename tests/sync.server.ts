import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDefaultPreferences, createSeedData, createTask } from '../src/data'
import { SyncClient, type SavedSync, type SyncStatus } from '../src/sync/client'
import { emptyData } from '../src/sync/fields'
import { fromBase64Url, keysFrom } from '../src/sync/secret'
import type { KnotData } from '../src/types'
import { essence, patch } from './helpers'

// Against the real server, run on this machine by scripts/test-sync.mjs.
const server = process.env.KNOT_TEST_SERVER!
const secret = process.env.KNOT_TEST_SECRET!

const events = Object.assign(new EventTarget(), {})
vi.stubGlobal('window', events)
vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })

const open: SyncClient[] = []
afterEach(() => { for (const client of open.splice(0)) client.stop() })

function device(start: KnotData, saved: SavedSync | null = null, key = secret) {
  const it = { data: start, status: null as SyncStatus | null, client: null as unknown as SyncClient, edit: (change: (data: KnotData) => KnotData) => { it.data = change(it.data); it.client.changed() } }
  it.client = new SyncClient({ config: { server, secret: key }, saved, getData: () => it.data, setData: (data) => { it.data = data }, onStatus: (status) => { it.status = status }, onRecord: () => {} })
  open.push(it.client)
  return it
}
const until = (check: () => void) => vi.waitFor(check, { timeout: 8000, interval: 25 })
const nothing = () => emptyData(createDefaultPreferences())

describe('the server', () => {
  it('keeps two devices in step, live', async () => {
    const mac = device(createSeedData())
    await mac.client.start()
    expect(mac.status?.phase).toBe('synced')
    const phone = device(nothing())
    await phone.client.start()
    for (const task of mac.data.tasks) expect(phone.data.tasks).toContainEqual(task)

    const task = createTask(mac.data.lists[0].id, 'Added on the phone', 0)
    const from = Date.now()
    phone.edit((data) => ({ ...data, tasks: [...data.tasks, task] }))
    await until(() => expect(mac.data.tasks).toContainEqual(task))
    console.log('Phone to Mac:', Date.now() - from, 'ms')
    mac.edit((data) => patch(data, task.id, { title: 'Renamed on the Mac' }))
    phone.edit((data) => patch(data, task.id, { starred: true }))
    await until(() => { for (const each of [mac, phone]) expect(each.data.tasks.find((item) => item.id === task.id)).toMatchObject({ title: 'Renamed on the Mac', starred: true }) })
  })

  it('delivers what was added while the other device was off', async () => {
    const mac = device(nothing())
    await mac.client.start()
    const saved = JSON.parse(JSON.stringify(mac.client.record())) as SavedSync
    mac.client.stop()

    const phone = device(nothing())
    await phone.client.start()
    const task = createTask(phone.data.lists[0].id, 'While the Mac was closed', 0)
    phone.edit((data) => ({ ...data, tasks: [...data.tasks, task] }))
    await phone.client.sync()
    expect(phone.client.replica.hasPending).toBe(false)
    phone.client.stop()

    const again = device(mac.data, saved)
    await again.client.start()
    expect(again.data.tasks).toContainEqual(task)
    expect(essence(again.data)).toEqual(essence(phone.data))
  })

  it('folds a long log up without losing anything', async () => {
    const mac = device(nothing())
    await mac.client.start()
    const id = mac.data.tasks[0].id
    for (let index = 0; index < 205; index += 1) { mac.data = patch(mac.data, id, { title: `Title ${index}` }); await mac.client.sync() }
    await mac.client.sync()
    const { held } = await mac.client.request<{ held: { count: number } }>('GET', 'changes?after=0&epoch=')
    expect(held.count).toBeLessThan(20)
    const phone = device(nothing())
    await phone.client.start()
    expect(essence(phone.data)).toEqual(essence(mac.data))
  }, 30_000)

  it('turns away anyone without the secret, and shows no titles to the server', async () => {
    const stranger = device(nothing(), null, Buffer.from(randomBytes(32)).toString('base64url'))
    await stranger.client.start()
    expect(stranger.status?.phase).toBe('refused')
    expect((await fetch(`${server}/api/changes`)).status).toBe(401)
    const { token } = await keysFrom(secret)
    const raw = await (await fetch(`${server}/api/changes?after=0&epoch=`, { headers: { Authorization: `Bearer ${token}` } })).json() as { parcels: string[] }
    expect(raw.parcels.length).toBeGreaterThan(0)
    for (const parcel of raw.parcels) expect(Buffer.from(parcel, 'base64').toString('latin1')).not.toMatch(/Title|Renamed|list/)
  })

  // Stands in for Apple's push service and for the phone: checks the signature and opens the message
  // the way a phone would.
  it('sends a sealed reminder at its time', async () => {
    const phoneKey = createECDH('prime256v1')
    phoneKey.generateKeys()
    const auth = randomBytes(16)
    const arrived = new Promise<{ headers: Record<string, unknown>; body: Buffer; at: number }>((resolve) => {
      const service = createServer((request, response) => {
        const parts: Buffer[] = []
        request.on('data', (part: Buffer) => parts.push(part))
        request.on('end', () => { response.writeHead(201).end(); service.close(); resolve({ headers: request.headers, body: Buffer.concat(parts), at: Date.now() }) })
      }).listen(Number(process.env.KNOT_TEST_PUSH_PORT), '127.0.0.1')
    })
    const phone = device(nothing())
    await phone.client.start()
    await phone.client.request('POST', 'push', { endpoint: `https://push.test/send`, keys: { p256dh: phoneKey.getPublicKey('base64url'), auth: auth.toString('base64url') } })
    const at = Date.now() + 2500
    phone.edit((data) => patch(data, data.tasks[0].id, { title: 'Call the bank', completed: false, reminderAt: new Date(at).toISOString() }))
    const push = await arrived
    expect(push.at - at).toBeGreaterThanOrEqual(-50)
    expect(push.at - at).toBeLessThan(3000)

    const [, jwt, key] = /^vapid t=([^,]+), k=(.+)$/.exec(String(push.headers.authorization))!
    const [head, claims, signature] = jwt.split('.')
    const verifier = await crypto.subtle.importKey('raw', fromBase64Url(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifier, fromBase64Url(signature), new TextEncoder().encode(`${head}.${claims}`))).toBe(true)
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString()).aud).toBe('https://push.test')

    const { body } = push
    const salt = body.subarray(0, 16)
    const theirs = body.subarray(21, 21 + body[20])
    const shared = phoneKey.computeSecret(theirs)
    const input = Buffer.from(hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), phoneKey.getPublicKey(), theirs]), 32))
    const cek = Buffer.from(hkdfSync('sha256', input, salt, 'Content-Encoding: aes128gcm\0', 16))
    const nonce = Buffer.from(hkdfSync('sha256', input, salt, 'Content-Encoding: nonce\0', 12))
    const locked = body.subarray(21 + body[20])
    const decipher = createDecipheriv('aes-128-gcm', cek, nonce)
    decipher.setAuthTag(locked.subarray(-16))
    const plain = Buffer.concat([decipher.update(locked.subarray(0, -16)), decipher.final()])
    expect(plain.at(-1)).toBe(2)
    const sealed = plain.subarray(0, -1).toString()
    expect(sealed).not.toContain('bank')
    expect(await (await keysFrom(secret)).open(fromBase64Url(sealed))).toMatchObject({ title: 'Call the bank' })
  }, 15_000)
})
