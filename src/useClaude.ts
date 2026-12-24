import { useEffect, useState } from 'react'

export interface ClaudeApi {
  supported: boolean // false in the web build and in development
  connected: boolean
  busy: boolean
  toggle: () => void
}

// Whether Claude has Knot's connector in its settings, and the switch that adds or removes it.
export function useClaude(onMessage: (message: string) => void): ClaudeApi {
  const [status, setStatus] = useState({ supported: false, connected: false })
  const [busy, setBusy] = useState(false)

  // Claude's settings can change outside Knot, so they are read again when the window comes forward.
  useEffect(() => {
    const refresh = () => { window.knot?.claudeStatus?.().then(setStatus).catch(() => {}) }
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  const toggle = async () => {
    const knot = window.knot
    if (!knot || busy) return
    setBusy(true)
    try {
      const { connected, message } = await knot.connectClaude(!status.connected)
      setStatus((current) => ({ ...current, connected }))
      onMessage(message)
    } catch {
      onMessage('Couldn’t change Claude’s settings')
    } finally {
      setBusy(false)
    }
  }

  return { ...status, busy, toggle }
}
