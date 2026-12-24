import type { SavedSync, SyncConfig } from '../src/sync/client'
import type { Preferences } from '../src/types'

// What the phone keeps between openings: how to reach the mailbox, the record of every piece of the
// data (the data itself is put together from it) and this phone's own preferences.
interface Kept {
  setup: SyncConfig
  sync: SavedSync
  preferences: Pick<Preferences, 'theme'>
}

let opening: Promise<IDBDatabase> | null = null

function database() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('knot', 1)
    request.onupgradeneeded = () => { request.result.createObjectStore('kept') }
    request.onsuccess = () => {
      // iOS can drop the connection while the app is away; the next use opens it again.
      request.result.onclose = () => { opening = null }
      resolve(request.result)
    }
    request.onerror = () => { opening = null; reject(request.error) }
  })
  return opening
}

async function transact<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const attempt = async () => {
    const transaction = (await database()).transaction('kept', mode)
    const request = work(transaction.objectStore('kept'))
    return new Promise<T>((resolve, reject) => {
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = transaction.onerror = () => reject(transaction.error ?? request.error)
    })
  }
  try {
    return await attempt()
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error
    opening = null
    return attempt()
  }
}

export const recall = <K extends keyof Kept>(name: K) => transact('readonly', (store) => store.get(name)) as Promise<Kept[K] | undefined>
export const keep = <K extends keyof Kept>(name: K, value: Kept[K]) => transact('readwrite', (store) => store.put(value, name))
export const forgetAll = () => transact('readwrite', (store) => store.clear())
