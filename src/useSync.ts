import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SyncClient, isSyncConfig, type SavedSync, type SyncConfig, type SyncStatus } from './sync/client'
import type { KnotData } from './types'

export interface SyncSetup { config: unknown; state: unknown }

export interface SyncApi {
  config: SyncConfig | null // null when syncing isn't set up
  status: SyncStatus
  begin: (setup: SyncSetup | null, useState: boolean) => void
  changed: () => void
  record: () => SavedSync | undefined // to be saved together with the data it describes
}

const NOT_YET: SyncStatus = { phase: 'syncing', at: null }

function isSaved(value: unknown): value is SavedSync {
  const saved = value as Partial<SavedSync> | null
  return saved?.version === 1 && saved.replica?.version === 1
}

// Syncing with the phone, for the Mac app. Does nothing until `begin` is given a setup.
export function useSync(latest: { readonly current: KnotData }, setData: (data: KnotData) => void, onRecord: () => void): SyncApi {
  const client = useRef<SyncClient | null>(null)
  const [config, setConfig] = useState<SyncConfig | null>(null)
  const [status, setStatus] = useState<SyncStatus>(NOT_YET)
  const recorded = useRef(onRecord)
  useEffect(() => { recorded.current = onRecord })

  const begin = useCallback((setup: SyncSetup | null, keepRecord: boolean) => {
    if (client.current || !setup || !isSyncConfig(setup.config)) return
    setConfig(setup.config)
    client.current = new SyncClient({
      config: setup.config,
      saved: keepRecord && isSaved(setup.state) ? setup.state : null,
      getData: () => latest.current,
      setData,
      onStatus: setStatus,
      onRecord: () => recorded.current(),
    })
    void client.current.start()
  }, [latest, setData])
  const changed = useCallback(() => client.current?.changed(), [])
  const record = useCallback(() => client.current?.record(), [])
  useEffect(() => () => { client.current?.stop(); client.current = null }, [])

  return useMemo(() => ({ config, status, begin, changed, record }), [config, status, begin, changed, record])
}

export function syncLabel({ phase, at }: SyncStatus) {
  if (phase === 'synced') return 'In sync'
  if (phase === 'offline') return 'Offline'
  if (phase === 'refused') return 'Not accepted'
  if (phase === 'failed') return 'Trying again'
  return at === null ? 'Connecting…' : 'Syncing…'
}
