import { fromBase64Url } from '../src/sync/secret'
import type { SyncClient } from '../src/sync/client'

export type NotificationState = 'unavailable' | 'off' | 'on' | 'blocked'

const available = () => 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window

export async function notificationState(): Promise<NotificationState> {
  if (!available()) return 'unavailable'
  if (Notification.permission === 'denied') return 'blocked'
  if (Notification.permission !== 'granted') return 'off'
  return await (await navigator.serviceWorker.ready).pushManager.getSubscription() ? 'on' : 'off'
}

// Has to be called from a tap: iOS only asks then.
export async function turnOnNotifications(client: SyncClient): Promise<NotificationState> {
  if (!available()) return 'unavailable'
  if (await Notification.requestPermission() !== 'granted') return notificationState()
  await register(client)
  return 'on'
}

async function register(client: SyncClient) {
  const { pushManager } = await navigator.serviceWorker.ready
  const { key } = await client.request<{ key: string }>('GET', 'push')
  const wanted = fromBase64Url(key)
  let subscription = await pushManager.getSubscription()
  // A server that was set up again signs with another key, which the old subscription won't accept.
  const current = subscription?.options.applicationServerKey
  if (subscription && current && !new Uint8Array(current).every((byte, index) => byte === wanted[index])) { await subscription.unsubscribe(); subscription = null }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted })
  await client.request('POST', 'push', subscription.toJSON())
}

export async function turnOffNotifications(client: SyncClient) {
  const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
  if (!subscription) return
  await client.request('DELETE', 'push', { endpoint: subscription.endpoint })
  await subscription.unsubscribe()
}

// iOS can replace a subscription on its own, so the server is told the current one at every opening.
export async function refreshNotifications(client: SyncClient) {
  if (await notificationState() === 'on') await register(client)
}
