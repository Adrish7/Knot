// Web Push, by hand: the message is encrypted for the one phone it is going to (RFC 8291) and signed
// so Apple's push service knows who is sending (RFC 8292). What is inside is already sealed with the
// user's own key, so neither this server nor Apple can read a reminder.

export interface Subscription extends Record<string, SqlStorageValue> { endpoint: string; p256dh: string; auth: string }
export interface VapidKeys { publicKey: string; privateKey: JsonWebKey }

const encoder = new TextEncoder()

const toBase64Url = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromBase64Url = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0))
const join = (...parts: Uint8Array[]) => {
  const whole = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let at = 0
  for (const part of parts) { whole.set(part, at); at += part.length }
  return whole
}

export async function createVapidKeys(): Promise<VapidKeys> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  return {
    publicKey: toBase64Url(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer),
    privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey,
  }
}

async function authorization(endpoint: string, keys: VapidKeys, contact: string) {
  const key = await crypto.subtle.importKey('jwk', keys.privateKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const part = (value: unknown) => toBase64Url(encoder.encode(JSON.stringify(value)))
  // `sub` is who to contact about misuse: this server's own address, rather than a person's.
  const claims = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact })}`
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(claims))
  return `vapid t=${claims}.${toBase64Url(signature)}, k=${keys.publicKey}`
}

async function hkdf(salt: Uint8Array, input: Uint8Array, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey('raw', input, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}

export async function encryptFor(subscription: Pick<Subscription, 'p256dh' | 'auth'>, message: Uint8Array): Promise<Uint8Array> {
  const theirs = fromBase64Url(subscription.p256dh)
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer)
  const publicKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  // Workers' types name this field $public; the runtime takes the standard name.
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, pair.privateKey, 256))
  const input = await hkdf(fromBase64Url(subscription.auth), shared, join(encoder.encode('WebPush: info\0'), theirs, ours), 32)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, input, encoder.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt'])
  const iv = await hkdf(salt, input, encoder.encode('Content-Encoding: nonce\0'), 12)
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(message, new Uint8Array([2]))))
  const header = new Uint8Array(21)
  header.set(salt)
  new DataView(header.buffer).setUint32(16, 4096)
  header[20] = ours.length
  return join(header, ours, locked)
}

export async function sendPush(subscription: Subscription, message: string, keys: VapidKeys, contact: string, deliverTo = subscription.endpoint): Promise<number> {
  const response = await fetch(deliverTo, {
    method: 'POST',
    headers: { 'Authorization': await authorization(subscription.endpoint, keys, contact), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'TTL': '86400', 'Urgency': 'high' },
    body: await encryptFor(subscription, encoder.encode(message)),
  })
  await response.body?.cancel()
  return response.status
}
