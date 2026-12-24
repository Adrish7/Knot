import type { SavedSync } from './sync/client'
import type { KnotData, ThemeMode } from './types'
import type { SyncSetup } from './useSync'

export interface AvailableUpdate {
  version: string
  size: number
  downloadUrl: string
  releaseUrl: string
  notes?: string // the release's notes, as written on GitHub (short Markdown)
}

export interface UpdateProgress {
  phase: 'downloading' | 'installing' | 'restarting'
  fraction: number // 0–1, of the download
}

export interface InstallResult {
  ok: boolean
  opened?: boolean // the DMG was opened in Finder for a manual install
  message?: string
}

export interface ClaudeStatus {
  supported: boolean // false in development, where there is no connector to point Claude at
  connected: boolean
}

export type AssistantAnswer = { result: unknown } | { error: string }

declare global {
  interface Window {
    knot?: {
      load: () => Promise<KnotData | null>
      save: (data: KnotData, syncState?: SavedSync) => Promise<boolean>
      saveSync: (data: KnotData, syncState?: SavedSync) => boolean
      syncSetup?: () => Promise<SyncSetup | null>
      saveSyncState?: (state: SavedSync) => Promise<boolean>
      exportData: (data: KnotData) => Promise<boolean>
      importData: () => Promise<unknown>
      snapshotBeforeImport: () => Promise<boolean>
      setTheme: (theme: ThemeMode) => Promise<boolean>
      setLaunchAtLogin: (enabled: boolean) => Promise<boolean>
      keepAwake?: (enabled: boolean) => Promise<boolean>
      claudeStatus: () => Promise<ClaudeStatus>
      connectClaude: (enabled: boolean) => Promise<{ ok: boolean; connected: boolean; message: string }>
      onAssistantCall: (answer: (tool: string, args: unknown) => AssistantAnswer) => () => void
      version: () => Promise<string>
      checkForUpdate: (force?: boolean) => Promise<AvailableUpdate | null>
      installUpdate: () => Promise<InstallResult>
      onUpdateProgress: (callback: (progress: UpdateProgress) => void) => () => void
    }
  }
}
