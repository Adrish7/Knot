import { Bell, RefreshCw, Smartphone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { timeAgo } from '../src/format'
import { syncLabel } from '../src/useSync'
import type { ThemeMode } from '../src/types'
import { forgetAll } from './keep'
import { notificationState, turnOffNotifications, turnOnNotifications, type NotificationState } from './notifications'
import { BackBar } from './parts'
import { Sheet } from './Sheet'
import type { Knot } from './useKnot'

export function SettingsScreen({ knot }: { knot: Knot }) {
  const { data, setTheme, status, client } = knot
  const [reminders, setReminders] = useState<NotificationState | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => { void notificationState().then(setReminders).catch(() => setReminders('unavailable')) }, [])
  const switchReminders = async () => {
    const sync = client.current
    if (!sync || busy) return
    setBusy(true)
    setProblem(null)
    try {
      if (reminders === 'on') { await turnOffNotifications(sync); setReminders('off') } else setReminders(await turnOnNotifications(sync))
    } catch { setProblem('That didn’t work. Check your connection and try again.') } finally { setBusy(false) }
  }
  const unsent = client.current?.replica.hasPending ?? false
  return (
    <>
      <BackBar />
      <main className="scroll">
        <div className="screen-title"><h1>Settings</h1></div>
        <div className="fields">
          <div className="field"><span>Appearance</span>
            <div className="segmented" role="radiogroup" aria-label="Appearance">{(['system', 'light', 'dark'] as ThemeMode[]).map((mode) => <button type="button" key={mode} role="radio" aria-checked={data.preferences.theme === mode} className={data.preferences.theme === mode ? 'active' : ''} onClick={() => setTheme(mode)}>{mode === 'system' ? 'Auto' : mode === 'light' ? 'Light' : 'Dark'}</button>)}</div>
          </div>
          <button type="button" className="field" role="switch" aria-checked={reminders === 'on'} disabled={busy || reminders === null || reminders === 'blocked' || reminders === 'unavailable'} onClick={() => void switchReminders()}><Bell /><span>Reminders on this iPhone</span><span className={`switch ${reminders === 'on' ? 'on' : ''}`} /></button>
          {(problem || reminders === 'blocked' || reminders === 'unavailable') && <p className="field-note">{problem ?? (reminders === 'blocked' ? 'Notifications are turned off for Knot. You can allow them in the iPhone’s Settings, under Notifications.' : 'Reminders work once Knot is on your Home Screen.')}</p>}
          <button type="button" className="field" onClick={() => void client.current?.sync()}><RefreshCw /><span>Sync</span><b>{status.phase === 'synced' && status.at ? `In sync, ${timeAgo(new Date(status.at).toISOString()).toLowerCase()}` : syncLabel(status)}</b></button>
          <button type="button" className="field is-danger" onClick={() => setLeaving(true)}><Smartphone /><span>Disconnect this iPhone</span></button>
        </div>
      </main>
      {leaving && <Sheet title="Disconnect this iPhone?" onClose={() => setLeaving(false)}>
        <p className="sheet-text">{unsent ? 'Some changes made here haven’t reached your Mac yet and would be lost.' : 'Your tasks are removed from this iPhone and stay on your Mac. Scan the code on your Mac to connect again.'}</p>
        <button type="button" className="phone-button is-danger" onClick={() => { void (async () => { const sync = client.current; if (sync && reminders === 'on') await turnOffNotifications(sync).catch(() => {}); sync?.stop(); await forgetAll(); location.replace('/') })() }}>Disconnect</button>
      </Sheet>}
    </>
  )
}
