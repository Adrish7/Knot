import { fromBase64Url, keysFrom } from '../src/sync/secret'
import { recall } from './keep'

// Runs beside the app: keeps its files on the phone so it opens at once, connected or not, and shows
// reminders when they arrive, which can be while Knot is closed.

interface WorkerEvent extends Event { waitUntil(work: Promise<unknown>): void }
interface FetchEvent extends WorkerEvent { request: Request; respondWith(response: Promise<Response>): void }
interface PushEvent extends WorkerEvent { data: { text(): string } | null }
interface NotificationClickEvent extends WorkerEvent { notification: Notification }
interface WindowClient { url: string; navigate(url: string): Promise<WindowClient | null>; focus(): Promise<WindowClient>; postMessage(message: unknown): void }
interface Worker {
  addEventListener(type: 'install' | 'activate', listener: (event: WorkerEvent) => void): void
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void
  addEventListener(type: 'push', listener: (event: PushEvent) => void): void
  addEventListener(type: 'notificationclick', listener: (event: NotificationClickEvent) => void): void
  skipWaiting(): Promise<void>
  registration: ServiceWorkerRegistration
  clients: { claim(): Promise<void>; matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<WindowClient[]>; openWindow(url: string): Promise<WindowClient | null> }
}
const worker = self as unknown as Worker

const files = JSON.parse('__KNOT_FILES__') as string[] // filled in when it is built
const store = 'knot-__KNOT_VERSION__'

worker.addEventListener('install', (event) => event.waitUntil((async () => {
  await (await caches.open(store)).addAll(files.map((file) => new Request(file, { cache: 'reload' })))
  await worker.skipWaiting()
})()))

worker.addEventListener('activate', (event) => event.waitUntil((async () => {
  // iOS keeps the look of the clock's strip from the page an icon was added from, so a page from
  // before that changed is swapped at once: adding Knot from it again would bring the blur back.
  let outdated = false
  for (const name of await caches.keys()) if (name !== store) {
    const page = await (await caches.open(name)).match('/')
    if (page && (await page.text()).includes('content="black-translucent"')) outdated = true
    await caches.delete(name)
  }
  await worker.clients.claim()
  if (outdated) for (const client of await worker.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
    const url = new URL(client.url)
    url.searchParams.set('new', '1') // the same address with a # would only scroll
    void client.navigate(url.href).catch(() => {}) // not awaited: the new page can't load until this is over
  }
})()))

worker.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  event.respondWith((async () => await caches.match(event.request.mode === 'navigate' ? '/' : event.request) ?? fetch(event.request))())
})

worker.addEventListener('push', (event) => event.waitUntil((async () => {
  // Every push has to show something, so one that can't be opened still says a task is due.
  let reminder = { task: '', title: 'Knot', body: 'A task is due.' }
  try {
    const setup = await recall('setup')
    if (setup && event.data) reminder = await (await keysFrom(setup.secret)).open(fromBase64Url(event.data.text())) as typeof reminder
  } catch (error) { console.error('Could not open a reminder:', error) }
  await worker.registration.showNotification(reminder.title, { body: reminder.body || 'A task in Knot is due soon.', tag: reminder.task || undefined, icon: '/icon-180.png', data: { task: reminder.task } })
})()))

worker.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const task = (event.notification.data as { task?: string } | null)?.task ?? ''
  event.waitUntil((async () => {
    const [open] = await worker.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (!open) { await worker.clients.openWindow(task ? `/?task=${encodeURIComponent(task)}` : '/'); return }
    await open.focus()
    if (task) open.postMessage({ open: task })
  })())
})
