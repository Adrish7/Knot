import { useCallback, useEffect, useRef, useState } from 'react'
import { createDefaultPreferences } from '../src/data'
import { SyncClient, type SavedSync, type SyncConfig, type SyncStatus } from '../src/sync/client'
import { emptyData } from '../src/sync/fields'
import { useStore } from '../src/useStore'
import type { KnotData, ThemeMode } from '../src/types'
import { keep } from './keep'

export interface Opened { config: SyncConfig; saved: SavedSync | null; theme: ThemeMode }

// The phone's data, kept in step with the Mac's.
export function useKnot({ config, saved, theme: savedTheme }: Opened) {
  const { value: data, latest, set } = useStore<KnotData>(() => emptyData({ ...createDefaultPreferences(), theme: savedTheme }))
  const [status, setStatus] = useState<SyncStatus>({ phase: 'syncing', at: null })
  // Until the first time everything has arrived there is nothing to show or add to.
  const [ready, setReady] = useState(saved !== null && saved.epoch !== null)
  const client = useRef<SyncClient | null>(null)
  const writing = useRef<Promise<unknown> | null>(null)
  const writeAgain = useRef(false)

  // One write at a time, always of the newest record.
  const write = useCallback(() => {
    if (writing.current) { writeAgain.current = true; return }
    const current = client.current
    if (!current) return
    writing.current = keep('sync', current.record())
      .catch((error: unknown) => console.error('Could not save on this phone:', error))
      .finally(() => { writing.current = null; if (writeAgain.current) { writeAgain.current = false; write() } })
  }, [])

  useEffect(() => {
    const sync = new SyncClient({
      config, saved,
      getData: () => latest.current,
      setData: set,
      onStatus: (next) => { setStatus(next); if (next.phase === 'synced') setReady(true) },
      onRecord: write,
    })
    client.current = sync
    if (saved) set((current) => ({ ...sync.replica.data, preferences: current.preferences }))
    void sync.start()
    return () => { sync.stop(); client.current = null }
    // The setup only changes by opening the app afresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const setData = useCallback((change: (current: KnotData) => KnotData) => {
    set(change)
    write()
    client.current?.changed()
  }, [set, write])

  const setTheme = useCallback((theme: ThemeMode) => {
    set((current) => ({ ...current, preferences: { ...current.preferences, theme } }))
    void keep('preferences', { theme })
  }, [set])

  return { data, latest, setData, setTheme, status, ready, client }
}

export type Knot = ReturnType<typeof useKnot>
