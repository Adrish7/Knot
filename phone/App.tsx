import { CalendarDays, CheckCircle2, CloudOff, List, Plus, Sun, Timer } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { palette, uid } from '../src/data'
import { todayKey } from '../src/format'
import { sortTags } from '../src/tags'
import { isRunning } from '../src/time'
import { TagsContext, type TagsApi } from '../src/components/Tags'
import { removeTagFrom } from '../src/actions'
import type { Tag } from '../src/types'
import { ApiContext, changes, type Api, type Note, type Screen, type Tab } from './api'
import { AddSheet, type AddDefaults } from './AddSheet'
import { CalendarTab } from './CalendarTab'
import { ListScreen, ListsTab, ViewScreen } from './Lists'
import { refreshNotifications } from './notifications'
import { SettingsScreen } from './Settings'
import { StopwatchTab } from './Stopwatch'
import { TaskScreen } from './TaskScreen'
import { TodayTab } from './Today'
import { useKnot, type Opened } from './useKnot'

const tabs: { id: Tab; name: string; icon: React.ReactNode; color: string }[] = [
  { id: 'today', name: 'Today', icon: <Sun />, color: 'var(--c-today)' },
  { id: 'calendar', name: 'Calendar', icon: <CalendarDays />, color: 'var(--c-calendar)' },
  { id: 'lists', name: 'Lists', icon: <List />, color: 'var(--c-all)' },
  { id: 'stopwatch', name: 'Stopwatch', icon: <Timer />, color: 'var(--c-timer)' },
]

type Layer = Screen & { key: number }

export function App(opened: Opened) {
  const knot = useKnot(opened)
  const { data, latest, setData, status, ready, client } = knot
  const [tab, setTab] = useState<Tab>('today')
  const [stack, setStack] = useState<Layer[]>([])
  const [closing, setClosing] = useState<Layer | null>(null)
  const [adding, setAdding] = useState<AddDefaults | null>(null)
  const [day, setDay] = useState(todayKey) // the day picked in the calendar
  const [note, setNote] = useState<(Note & { key: number }) | null>(null)
  const nextKey = useRef(1)
  const byButton = useRef(false)

  // Day-relative screens turn over at 6 AM, and when the app comes back after a while.
  const [, setMinute] = useState(0)
  useEffect(() => {
    const tick = () => setMinute((minute) => minute + 1)
    const timer = window.setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [])

  // ----- Moving around. Every screen opened is a step in the history, so the swipe from the
  // screen's edge goes back the way it does everywhere else on the phone.
  const open = useCallback((screen: Screen) => {
    const key = nextKey.current++
    setStack((current) => { history.pushState({ depth: current.length + 1 }, ''); return [...current, { ...screen, key }] })
  }, [])
  const back = useCallback(() => { byButton.current = true; history.back() }, [])
  const depth = useRef(0)
  useEffect(() => { depth.current = stack.length })
  useEffect(() => {
    history.replaceState({ depth: 0 }, '')
    const onPop = (event: PopStateEvent) => {
      const left = (event.state as { depth?: number } | null)?.depth ?? 0
      setStack((current) => {
        // The swipe already moved the screen away; only a tapped Back needs to be seen going.
        if (byButton.current && current.length > left) setClosing(current[current.length - 1])
        byButton.current = false
        return current.slice(0, left)
      })
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(() => setClosing(null), 260)
    return () => window.clearTimeout(timer)
  }, [closing])
  const chooseTab = (next: Tab) => {
    if (stack.length > 0) { byButton.current = next === tab; history.go(-stack.length) }
    else if (next === tab) document.querySelector('.tab-page.is-shown .scroll')?.scrollTo({ top: 0, behavior: 'smooth' })
    if (next === 'calendar' && next === tab && stack.length === 0) setDay(todayKey())
    setTab(next)
  }

  const say = useCallback((text: Note) => setNote({ ...text, key: nextKey.current++ }), [])
  useEffect(() => {
    if (!note) return
    const timer = window.setTimeout(() => setNote(null), note.undo ? 4500 : 2200)
    return () => window.clearTimeout(timer)
  }, [note])

  const actions = useMemo(() => changes({ latest, setData }, say), [latest, setData, say])
  const api = useMemo<Api>(() => ({ ...actions, data, open, back, say }), [actions, data, open, back, say])

  // A reminder tapped: the task it was for.
  useEffect(() => {
    if (!ready) return
    const show = (id: string) => { if (latest.current.tasks.some((task) => task.id === id)) open({ kind: 'task', id }) }
    const asked = new URLSearchParams(location.search).get('task')
    if (asked) { history.replaceState({ depth: 0 }, '', '/'); show(asked) }
    const onMessage = (event: MessageEvent) => { const id = (event.data as { open?: unknown } | null)?.open; if (typeof id === 'string') show(id) }
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage)
  }, [ready, latest, open])

  const synced = status.phase === 'synced'
  useEffect(() => { if (synced && client.current) void refreshNotifications(client.current).catch(() => {}) }, [synced, client])

  const tagsApi = useMemo<TagsApi>(() => ({
    tags: sortTags(data.tags),
    create: (name) => {
      const used = new Set(latest.current.tags.map((item) => item.color))
      const tag: Tag = { id: uid('tag'), name: name.trim() || 'Untitled tag', color: palette.find((color) => !used.has(color)) ?? palette[latest.current.tags.length % palette.length], isBreak: false, sortOrder: latest.current.tags.reduce((order, item) => Math.max(order, item.sortOrder + 1), 0) }
      setData((current) => ({ ...current, tags: [...current.tags, tag] }))
      return tag
    },
    update: (id, patch) => setData((current) => ({ ...current, tags: current.tags.map((tag) => tag.id === id ? { ...tag, ...patch } : tag) })),
    remove: (id) => setData((current) => removeTagFrom(current, id)),
  }), [data.tags, latest, setData])

  useTheme(data.preferences.theme)
  useKeyboard()

  if (!ready) {
    const problem = status.phase === 'offline' ? 'This iPhone is offline. Your tasks will load once it’s connected.'
      : status.phase === 'refused' ? 'This link no longer works. Scan the code in Knot on your Mac again.'
      : status.phase === 'failed' ? 'The server isn’t answering. Trying again.' : null
    return <main className="welcome"><img src="/icon-180.png" alt="" /><h1>{problem ? 'Not connected' : 'Getting your tasks'}</h1>{problem && <p role="status">{problem}</p>}{status.phase === 'refused' && <button type="button" className="phone-button" onClick={() => void import('./keep').then(({ forgetAll }) => forgetAll()).then(() => location.replace('/'))}>Connect again</button>}</main>
  }

  const top = stack[stack.length - 1]
  const running = isRunning(data.stopwatch) || data.tasks.some((task) => isRunning(task.time))
  const canAdd = !top || top.kind === 'list' || (top.kind === 'view' && top.view === 'starred')
  // Focusing has to happen inside the tap for iOS to bring up the keyboard.
  const startAdding = () => {
    const defaults: AddDefaults = top?.kind === 'list' ? { listId: top.id, day: null }
      : top?.kind === 'view' ? { day: null, starred: true }
      : tab === 'today' ? { day: todayKey() }
      : tab === 'calendar' ? { listId: null, day }
      : tab === 'stopwatch' ? { listId: null, day: todayKey() } : { day: null }
    flushSync(() => setAdding(defaults))
    document.querySelector<HTMLElement>('.add-title')?.focus()
  }

  const show = (layer: Layer) => {
    switch (layer.kind) {
      case 'task': return <TaskScreen id={layer.id} />
      case 'list': return <ListScreen id={layer.id} />
      case 'view': return <ViewScreen view={layer.view} />
      case 'settings': return <SettingsScreen knot={knot} />
    }
  }

  return (
    <ApiContext.Provider value={api}>
      <TagsContext.Provider value={tagsApi}>
        <div className="phone">
          <div className="phone-pages">
            {tabs.map(({ id }) => (
              <div key={id} className={`tab-page ${id === tab ? 'is-shown' : ''}`} inert={id !== tab || stack.length > 0}>
                {id === 'today' ? <TodayTab client={client} synced={synced} />
                  : id === 'calendar' ? <CalendarTab day={day} onDay={setDay} />
                  : id === 'lists' ? <ListsTab />
                  : <StopwatchTab active={id === tab && stack.length === 0} />}
              </div>
            ))}
            {stack.map((layer, index) => <div key={layer.key} className="layer" inert={index < stack.length - 1}>{show(layer)}</div>)}
            {closing && !stack.some((layer) => layer.key === closing.key) && <div key={`closing-${closing.key}`} className="layer is-closing" inert>{show(closing)}</div>}
          </div>

          {!synced && status.phase !== 'syncing' && (
            <div className="sync-note" role="status"><CloudOff />{status.phase === 'offline' ? 'Offline. Changes are saved and will sync later.' : status.phase === 'refused' ? 'This iPhone was disconnected from your Mac.' : 'Can’t reach the server. Trying again.'}</div>
          )}

          <nav className="tab-bar">
            {tabs.map(({ id, name, icon, color }) => (
              <button key={id} type="button" className={id === tab ? 'is-on' : ''} style={{ '--tab-color': color } as React.CSSProperties} aria-current={id === tab ? 'page' : undefined} onClick={() => chooseTab(id)}>
                {icon}<span>{name}</span>{id === 'stopwatch' && running && <i className="run-dot" />}
              </button>
            ))}
          </nav>
          {canAdd && <button type="button" className="add-button" aria-label="New task" onClick={startAdding}><Plus /></button>}
          {adding && <AddSheet defaults={adding} onClose={() => setAdding(null)} />}
          {note && createPortal(
            <div key={note.key} className="toast phone-toast" role="status"><CheckCircle2 size={18} />{note.text}{note.undo && <button type="button" onClick={() => { note.undo!(); setNote(null) }}>Undo</button>}</div>,
            document.body,
          )}
        </div>
      </TagsContext.Provider>
    </ApiContext.Provider>
  )
}

function useTheme(mode: 'light' | 'dark' | 'system') {
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const theme = mode === 'system' ? (media.matches ? 'dark' : 'light') : mode
      document.documentElement.dataset.theme = theme
      document.documentElement.style.colorScheme = theme
      for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = theme === 'dark' ? '#232326' : '#ffffff'
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [mode])
}

// The iPhone's keyboard lies over the page rather than making it shorter, so what sits at the bottom
// is told how high the keyboard reaches.
function useKeyboard() {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const measure = () => {
      const height = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      document.documentElement.style.setProperty('--keyboard', `${height > 80 ? height : 0}px`)
      document.documentElement.classList.toggle('has-keyboard', height > 80)
    }
    viewport.addEventListener('resize', measure)
    viewport.addEventListener('scroll', measure)
    return () => { viewport.removeEventListener('resize', measure); viewport.removeEventListener('scroll', measure) }
  }, [])
}
