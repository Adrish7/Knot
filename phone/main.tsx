import { createRoot } from 'react-dom/client'
import type { SyncConfig } from '../src/sync/client'
import '../src/styles.css'
import './phone.css'
import { App } from './App'
import { keep, recall } from './keep'
import { secretIn } from './link'
import { showLastTheme } from './theme'
import { InstallPage, PairPage } from './Welcome'

// Which of three things to show: how to add Knot to the Home Screen (in a browser), a place to paste
// the link (on the Home Screen without it), or Knot itself.

const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const isPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

showLastTheme()

async function open() {
  const root = createRoot(document.getElementById('root')!)
  const secret = secretIn(location.hash)

  // The Home Screen app doesn't share storage with Safari, so the link has to come along: it is made
  // the address the icon opens.
  if (isPhone && !standalone && secret) return root.render(<InstallPage secret={secret} />)

  const start = async (setup: SyncConfig) => {
    const [saved, preferences] = await Promise.all([recall('sync'), recall('preferences')])
    root.render(<App config={setup} saved={saved ?? null} theme={preferences?.theme ?? 'system'} />)
  }
  let setup = await recall('setup')
  if (secret && setup?.secret !== secret) { setup = { server: location.origin, secret }; await keep('setup', setup) }
  if (secret) history.replaceState(null, '', '/')
  if (setup) return start(setup)
  root.render(<PairPage standalone={standalone} onPair={async (found) => { const made = { server: location.origin, secret: found }; await keep('setup', made); await start(made) }} />)
}

void open()

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js', { type: 'module' })
  // The phone keeps an app in the background for days, so look for a newer version on coming back.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void navigator.serviceWorker.ready.then((registration) => registration.update()).catch(() => {}) })
}
// Asks iOS not to clear Knot's storage when space runs low.
void navigator.storage?.persist?.()
