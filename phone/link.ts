import { isSecret } from '../src/sync/secret'

// The key inside a pairing link, or null when there isn't one.
export function secretIn(link: string) {
  const secret = /[#&]pair=([A-Za-z0-9_-]{43})(?:$|[&\s])/.exec(link)?.[1]
  return isSecret(secret) ? secret : null
}
