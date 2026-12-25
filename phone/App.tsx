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
import { followTheme } from './theme'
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
  const [closing, setClosing] = useState<{ layer: Layer; api: Api } | null>(null)
  const [adding, setAdding] = useState<AddDefaults | null>(null)
  const [day, setDay] = useState(todayKey) // the day picked in the calendar
  const [note, setNote] = useState<(Note & { key: number; high: boolean }) | null>(null)
  const nextKey = useRef(1)
  const [swiped, setSwiped] = useState(false)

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
  const shown = useRef(stack)
  const shownApi = useRef<Api | null>(null)
  useEffect(() => { shown.current = stack })
  const catchingUp = useRef(0) // a timer, while the history is still on its way back
  const open = useCallback((screen: Screen) => {
    if (catchingUp.current) return
    const key = nextKey.current++
    setSwiped(false)
    setStack((current) => { history.pushState({ depth: current.length + 1 }, ''); return [...current, { ...screen, key }] })
  }, [])
  // The history takes a moment to go back, so the screen leaves without waiting for it.
  const leave = useCallback((left: number, seen: boolean) => {
    const current = shown.current
    if (current.length <= left || catchingUp.current) return
    catchingUp.current = window.setTimeout(() => { catchingUp.current = 0 }, 600)
    setSwiped(!seen)
    if (seen) setClosing({ layer: current[current.length - 1], api: shownApi.current! })
    setStack(current.slice(0, left))
    history.go(left - current.length)
  }, [])
  const back = useCallback(() => leave(shown.current.length - 1, true), [leave])
  useEffect(() => {
    history.replaceState({ depth: 0 }, '')
    const onPop = (event: PopStateEvent) => {
      if (catchingUp.current) { window.clearTimeout(catchingUp.current); catchingUp.current = 0; return }
      // A swipe has moved the screen away already.
      const left = (event.state as { depth?: number } | null)?.depth ?? 0
      setSwiped(true)
      setStack((current) => current.slice(0, left))
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(() => setClosing(null), 380)
    return () => window.clearTimeout(timer)
  }, [closing])
  const chooseTab = (next: Tab) => {
    if (stack.length > 0) leave(0, next === tab)
    else if (next === tab) document.querySelector('.tab-page.is-shown .scroll')?.scrollTo({ top: 0, behavior: 'smooth' })
    if (next === 'calendar' && next === tab && stack.length === 0) setDay(todayKey())
    setTab(next)
  }

  const say = useCallback((text: Note) => setNote({ ...text, key: nextKey.current++, high: document.documentElement.classList.contains('has-keyboard') }), [])
  useEffect(() => {
    if (!note) return
    const timer = window.setTimeout(() => setNote(null), note.undo ? 4500 : 2200)
    return () => window.clearTimeout(timer)
  }, [note])

  const actions = useMemo(() => changes({ latest, setData }, say), [latest, setData, say])
  const api = useMemo<Api>(() => ({ ...actions, data, open, back, say }), [actions, data, open, back, say])
  useEffect(() => { shownApi.current = api })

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

  useEffect(() => followTheme(data.preferences.theme), [data.preferences.theme])
  useKeyboard()

  if (!ready) {
    const problem = status.phase === 'offline' ? 'This iPhone is offline. Your tasks will load once it’s connected.'
      : status.phase === 'refused' ? 'This link no longer works. Scan the code in Knot on your Mac again.'
      : status.phase === 'failed' ? 'The server isn’t answering. Trying again.' : null
    return <main className="welcome"><img src="/icon-180.png" alt="" /><h1>{problem ? 'Not connected' : 'Getting your tasks'}</h1>{problem && <p role="status">{problem}</p>}{status.phase === 'refused' && <button type="button" className="phone-button" onClick={() => void import('./keep').then(({ forgetAll }) => forgetAll()).then(() => location.replace('/'))}>Connect again</button>}</main>
  }

  const top = stack[stack.length - 1]
  const leaving = closing && !stack.some((layer) => layer.key === closing.layer.key) ? closing.layer : null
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
          <div className={`phone-pages ${swiped ? 'is-instant' : ''}`}>
            {tabs.map(({ id }) => (
              <div key={id} className={`tab-page ${id === tab ? 'is-shown' : ''}`} inert={id !== tab || stack.length > 0}>
                {id === 'today' ? <TodayTab client={client} synced={synced} />
                  : id === 'calendar' ? <CalendarTab day={day} onDay={setDay} />
                  : id === 'lists' ? <ListsTab />
                  : <StopwatchTab active={id === tab && stack.length === 0} />}
              </div>
            ))}
            {/* One on its way out keeps its place among them and shows what it did, also when that was just deleted. */}
            {(leaving ? [...stack, leaving] : stack).map((layer, index) => <div key={layer.key} className={`layer ${layer === leaving ? 'is-closing' : ''}`} inert={index !== stack.length - 1}><ApiContext.Provider value={layer === leaving ? closing!.api : api}>{show(layer)}</ApiContext.Provider></div>)}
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
          <button type="button" className={`add-button ${canAdd ? '' : 'is-away'}`} inert={!canAdd} aria-label="New task" onClick={startAdding}><Plus /></button>
          {adding && <AddSheet defaults={adding} onClose={() => setAdding(null)} />}
          {note && createPortal(
            <div key={note.key} className={`toast phone-toast ${note.high ? 'is-high' : ''}`} role="status"><CheckCircle2 size={18} />{note.text}{note.undo && <button type="button" onClick={() => { note.undo!(); setNote(null) }}>Undo</button>}</div>,
            document.body,
          )}
        </div>
      </TagsContext.Provider>
    </ApiContext.Provider>
  )
}

// The iPhone's keyboard lies over the page rather than making it shorter, so what sits at the bottom
// is told how high the keyboard reaches. iOS also slides the whole page up to show the line being
// written, title and all; the page is already short enough to show it, so it goes straight back.
function useKeyboard() {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const root = document.documentElement
    const known = () => `knot.keyboard.${window.innerWidth}`
    const lastHeight = () => { try { return Number(localStorage.getItem(known())) || 0 } catch { return 0 } }
    const risen = new WeakSet<Element>()
    let waiting: Element | null = null
    let writing: Element | null = null // the page being written on
    let glides: Animation[] = []
    let timer = 0
    let covering = 0
    const rise = () => { waiting?.classList.remove('is-waiting'); waiting = null }

    // Scrolls a page at once, but shows it moving there, the way the keyboard moves.
    const shift = (page: Element) => page.firstElementChild ? new DOMMatrix(getComputedStyle(page.firstElementChild).transform).m42 : 0
    const glide = (page: Element, change: () => void) => {
      const from = page.scrollTop - shift(page)
      change()
      const moved = page.scrollTop - from
      if (Math.abs(moved) >= 1) show(page, moved)
    }
    const show = (page: Element, moved: number) => {
      const [, duration, easing] = getComputedStyle(root).getPropertyValue('--rise').match(/(\d+)ms (.+)/) ?? ['', '370', 'ease']
      for (const old of glides) old.cancel()
      glides = [...page.children].map((part) => part.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: Number(duration), easing }))
      // iOS draws the caret where the line was a moment ago.
      const line = page.querySelector(':focus')
      if (line) glides.push(line.animate([{ caretColor: 'transparent' }, { caretColor: 'transparent' }], Number(duration) + 200))
    }
    // How far to scroll for the line being written to be clear of a keyboard this high.
    const covered = (field: Element, page: Element, height: number) => {
      const { top, bottom } = field.getBoundingClientRect()
      const off = window.scrollY - shift(page)
      return Math.max(0, Math.min(bottom + off + 12 - (document.body.offsetHeight - height), top - shift(page) - page.getBoundingClientRect().top))
    }

    const measure = () => {
      const height = Math.max(0, document.body.offsetHeight - viewport.height)
      const up = height > 80
      if (waiting && !up) return
      window.clearTimeout(timer)
      const opened = up && !root.classList.contains('has-keyboard')
      const closed = !up && root.classList.contains('has-room')
      const field = document.activeElement
      const settle = () => {
        root.style.setProperty('--keyboard', `${up ? height : 0}px`)
        root.classList.toggle('has-keyboard', up)
        if (!up) { window.clearTimeout(covering); root.classList.remove('has-room', 'is-covered') }
      }
      if (closed && writing?.isConnected) glide(writing, settle)
      else settle()
      rise()
      if (opened) {
        try { localStorage.setItem(known(), String(height)) } catch { /* measured again next time */ }
        writing = field?.closest('.sheet') ? null : field?.closest('.scroll') ?? null
        if (field && writing) {
          root.classList.add('has-room')
          for (const each of glides) each.play()
          const page = writing, hidden = covered(field, page, height)
          if (hidden) glide(page, () => page.scrollBy({ top: hidden, behavior: 'instant' }))
          // The page keeps its height until the keyboard is over it, so nothing disappears early.
          covering = window.setTimeout(() => root.classList.add('is-covered'), 400)
        }
      }
      if (window.scrollY || viewport.offsetTop) window.scrollTo(0, 0)
    }

    // Getting the keyboard ready holds everything up for a moment, and whatever set off at once
    // would skip ahead, so it sets off when the keyboard does.
    const onFocus = (event: FocusEvent) => {
      const field = event.target as Element
      const sheet = field.closest('.sheet-ground')
      const up = root.classList.contains('has-keyboard')
      if (!field.matches('[contenteditable], textarea, input:not([type="date"], [type="datetime-local"])')) return
      const page = field.closest('.scroll') as HTMLElement | null
      if (!sheet && page) {
        let moved = 0
        const height = up ? 0 : lastHeight()
        if (height) {
          root.style.setProperty('--keyboard', `${height}px`)
          root.classList.add('has-room')
          const from = page.scrollTop
          page.scrollBy({ top: covered(field, page, height), behavior: 'instant' })
          moved = page.scrollTop - from
          window.clearTimeout(timer)
          timer = window.setTimeout(() => { for (const each of glides) each.play(); measure() }, 800)
        }
        // iOS slides the whole page, title and all, to bring the line to the middle of what the
        // keyboard leaves. It measures before the next frame is drawn, so until then the line is
        // up there already, and nobody sees it.
        const { top, bottom } = field.getBoundingClientRect()
        page.style.transform = `translateY(${-Math.max(0, (top + bottom) / 2 - 150)}px)`
        requestAnimationFrame(() => {
          page.style.transform = ''
          if (moved) { show(page, moved); if (!root.classList.contains('has-keyboard')) for (const each of glides) each.pause() }
        })
      }
      if (up) return
      if (!sheet || risen.has(sheet)) return
      risen.add(sheet)
      waiting = sheet
      sheet.classList.add('is-waiting')
      window.clearTimeout(timer)
      // If the keyboard takes too long the sheet goes by its last known height, and comes down if
      // there is no keyboard.
      timer = window.setTimeout(() => {
        root.style.setProperty('--keyboard', `${lastHeight()}px`)
        rise()
        timer = window.setTimeout(measure, 800)
      }, 300)
    }
    // Put away from the keyboard itself, the news of it comes late. The line losing focus is earlier.
    const onBlur = (event: FocusEvent) => {
      if (event.relatedTarget || !(event.target as Element).closest('.sheet-ground:not(.is-waiting)')) return
      requestAnimationFrame(() => { if (!document.activeElement?.matches('input, textarea, select')) root.style.setProperty('--keyboard', '0px') })
    }
    document.addEventListener('focusin', onFocus)
    document.addEventListener('focusout', onBlur)
    viewport.addEventListener('resize', measure)
    viewport.addEventListener('scroll', measure)
    window.addEventListener('scroll', measure)
    return () => {
      window.clearTimeout(timer); window.clearTimeout(covering)
      document.removeEventListener('focusin', onFocus); document.removeEventListener('focusout', onBlur)
      viewport.removeEventListener('resize', measure); viewport.removeEventListener('scroll', measure)
      window.removeEventListener('scroll', measure)
    }
  }, [])
}
