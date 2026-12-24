// Everything that leaves a device is locked with a key only the user's own devices have. One 32-byte
// secret, shared by scanning a code, gives both that key and the password the server checks; neither
// can be worked out from the other, so the server can let a device in without being able to read
// anything it sends.

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function toBase64Url(bytes: Uint8Array) {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0))
}

export function createSecret() {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)))
}

export const isSecret = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)

export interface Keys {
  token: string // what the server checks (it keeps only a hash of it)
  seal: (value: unknown) => Promise<Uint8Array<ArrayBuffer>>
  open: (sealed: Uint8Array<ArrayBuffer>) => Promise<unknown>
}

export async function keysFrom(secret: string): Promise<Keys> {
  const base = await crypto.subtle.importKey('raw', fromBase64Url(secret), 'HKDF', false, ['deriveBits', 'deriveKey'])
  const purpose = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: encoder.encode(info) })
  const token = toBase64Url(new Uint8Array(await crypto.subtle.deriveBits(purpose('knot-sync/server'), base, 256)))
  const key = await crypto.subtle.deriveKey(purpose('knot-sync/data'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  return {
    token,
    async seal(value) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await squeeze(encoder.encode(JSON.stringify(value)), new CompressionStream('gzip')))
      const sealed = new Uint8Array(12 + locked.byteLength)
      sealed.set(iv)
      sealed.set(new Uint8Array(locked), 12)
      return sealed
    },
    async open(sealed) {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, 12) }, key, sealed.subarray(12))
      return JSON.parse(decoder.decode(await squeeze(new Uint8Array(plain), new DecompressionStream('gzip'))))
    },
  }
}

async function squeeze(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(through as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>)).arrayBuffer())
}
