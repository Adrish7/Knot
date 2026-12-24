import { CalendarDays, CheckCircle2, FolderOpen, Inbox, Maximize2, Pencil, Search, Star, Sun, Timer, Trash2 } from 'lucide-react'
import { Activity, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Board } from './components/Board'
import { CalendarPage } from './components/CalendarPage'
import { Completed } from './components/Completed'
import { Header } from './components/Header'
import { ConfirmModal, CreateListModal, RenameListModal } from './components/Modal'
import { Sidebar } from './components/Sidebar'
import { StopwatchPage } from './components/StopwatchPage'
import { TaskPage } from './components/TaskPage'
import { TaskPanel } from './components/TaskPanel'
import { PhoneModal } from './components/PhoneModal'
import { ListRing, listProgress } from './components/ListRing'
import { TagsContext, type TagsApi } from './components/Tags'
import { Trash } from './components/Trash'
import { UpdateNotice } from './components/UpdateNotice'
import { endSortOrder, makeTrashEntry, markDoneToday, markFocusDay, moveTaskTo, newTaskSortOrder, patchTask, placeFocus, removeFocusDay, removeListFrom, removeTagFrom, restoreFromTrash, setCompleted, startOn, trackOf, trashTask, withTrack } from './actions'
import { runTool } from './assistant'
import { createSeedData, createTask, normalizeData, palette, sortFocusDay, sortStarred, uid } from './data'
import { isForToday, todayDate, todayKey } from './format'
import { useActivity } from './activity'
import { useNow } from './useNow'
import { useStore } from './useStore'
import { useSync, type SyncSetup } from './useSync'
import { emptyData } from './sync/fields'
import { isSyncConfig } from './sync/client'
import { copyPage, pageText, setSubtaskDateIn, toggleSubtaskIn } from './page'
import { useClaude } from './useClaude'
import { useUpdate } from './useUpdate'
import { dayBalance, sortTags } from './tags'
import { emptyTrack, formatSpent, isRunning, mergeTracks, pauseTrack, setTotalSeconds, totalSeconds } from './time'
import type { AssistantAnswer } from './global'
import type { FocusStatus, KnotData, Tag, Task, TaskList, ThemeMode, ViewId } from './types'

const STORAGE_KEY = 'knot.desktop.data'
const longDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' })

interface Page {
  title: string
  icon: React.ReactNode
  color?: string
  subline?: string
  mode: 'board' | 'list' | 'smart'
}

function openTasksLabel(count: number) {
  return count === 0 ? 'All done' : `${count} open ${count === 1 ? 'task' : 'tasks'}`
}

// Whether a key press is going into a text field or a menu rather than to the app's shortcuts.
function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
}

function App() {
  const { value: data, latest, set: setData } = useStore<KnotData>(createSeedData)
  const [hydrated, setHydrated] = useState(false)
  // When saved data couldn't be read, the fresh workspace on screen is not saved over it (and over
  // its backups) until the user actually changes something.
  const unreadData = useRef<KnotData | null>(null)
  const [selectedView, setSelectedView] = useState<ViewId>('all')
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  // A page, open in place of the view it was opened from; going to any other view leaves it.
  const [pageView, setPageView] = useState<{ taskId: string; view: ViewId } | null>(null)
  // Which stopwatch the Stopwatch page shows: a task id, or null for the open stopwatch.
  const [stopwatchTarget, setStopwatchTarget] = useState<string | null>(null)
  const [quickAddListId, setQuickAddListId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [createListOpen, setCreateListOpen] = useState(false)
  const [renameList, setRenameList] = useState<TaskList | null>(null)
  const [listMenu, setListMenu] = useState<{ list: TaskList; x: number; y: number } | null>(null)
  const [confirmAction, setConfirmAction] = useState<{ title: string; message: string; confirmLabel: string; run: () => void | Promise<void> } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  // Bumped once a minute so day-relative views (Today, due labels) roll over when the day turns at 6 AM.
  const [clockTick, setClockTick] = useState(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const heldView = useRef<{ view: ViewId | null; node: React.ReactNode }>({ view: null, node: null })

  const showToast = (message: string) => {
    setToast(message)
    window.setTimeout(() => setToast((current) => current === message ? null : current), 2600)
  }
  const updates = useUpdate(showToast)
  // The data as it was last written to disk. The sync record is only ever saved with, or after, the
  // data it describes (electron/sync.cjs says why).
  const savedData = useRef<KnotData | null>(null)
  const recordTimer = useRef(0)
  const sync = useSync(latest, setData, () => {
    window.clearTimeout(recordTimer.current)
    recordTimer.current = window.setTimeout(() => {
      const record = savedData.current === latest.current ? sync.record() : undefined
      if (record) window.knot?.saveSyncState?.(record).catch(() => {})
    }, 400)
  })
  const [phoneOpen, setPhoneOpen] = useState(false)
  const claude = useClaude(showToast)
  const [updateOpen, setUpdateOpen] = useState(false)
  // The Stopwatch page's full screen: only the face, with the window in full screen as well.
  const [stopwatchFull, setStopwatchFull] = useState(false)

  useEffect(() => {
    let active = true
    ;(async () => {
      let opened = false
      try {
        const loaded = window.knot ? await window.knot.load() : JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
        const normalized = normalizeData(loaded)
        if (active && normalized) {
          setData(normalized)
          savedData.current = normalized
          opened = true
        } else if (active && loaded) {
          unreadData.current = data
          showToast('Saved data was not in a supported format. A fresh workspace is ready.')
        }
      } catch {
        unreadData.current = data
        showToast('Could not open saved data. A fresh workspace is ready.')
      } finally {
        // Only after the data: opening it may bring back a backup, which drops the sync record.
        const setup: SyncSetup | null = await window.knot?.syncSetup?.().catch(() => null) ?? null
        if (active) {
          // With nothing here to open, everything comes from the phone's side rather than sending it
          // the examples a new workspace starts with. The empty workspace isn't saved over a file that
          // couldn't be read; what arrives is.
          if (isSyncConfig(setup?.config) && !opened) { unreadData.current = emptyData(latest.current.preferences); setData(unreadData.current) }
          sync.begin(setup, opened)
          setHydrated(true)
        }
      }
    })()
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!hydrated) return
    // A stopwatch left running when the app closed is still running; show it first.
    const running = data.tasks.find((task) => isRunning(task.time))
    if (running) setStopwatchTarget(running.id)
    // Only on first load: afterwards the target follows the user's choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated])

  useEffect(() => {
    if (!hydrated || data === unreadData.current) return
    sync.changed()
    const timer = window.setTimeout(async () => {
      try {
        const now = latest.current
        if (window.knot) { await window.knot.save(now, sync.record()); savedData.current = now }
        else localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
      } catch {
        showToast('Changes could not be saved.')
      }
    }, 220)
    return () => window.clearTimeout(timer)
  }, [data, hydrated])

  useEffect(() => {
    if (!hydrated || data === unreadData.current) return
    const saveBeforeClose = () => {
      try {
        if (window.knot) window.knot.saveSync(latest.current, sync.record())
        else localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
      } catch {
        // The regular debounced save reports errors while the window is still interactive.
      }
    }
    window.addEventListener('beforeunload', saveBeforeClose)
    return () => window.removeEventListener('beforeunload', saveBeforeClose)
  }, [data, hydrated])

  // Claude's calls (assistant.ts). A call works on the newest data, with whatever has just come from
  // the phone, and its change is on screen before Claude has its answer.
  const answerCall = (tool: string, args: unknown): AssistantAnswer => {
    const current = latest.current
    if (current === unreadData.current) return { error: 'Knot could not read its saved data, so it is showing an empty workspace. Nothing was changed. Ask the user to open Knot.' }
    try {
      const outcome = runTool(current, tool, args)
      if (outcome.data !== current) {
        flushSync(() => {
          setData(outcome.data)
          if (outcome.stopwatch !== undefined) setStopwatchTarget(outcome.stopwatch)
          if (selectedView.startsWith('list:') && !outcome.data.lists.some((list) => `list:${list.id}` === selectedView)) setSelectedView('all')
          if (outcome.message) showToast(outcome.message)
        })
      }
      return { result: outcome.result }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }
  const answerCallRef = useRef(answerCall)
  useLayoutEffect(() => { answerCallRef.current = answerCall })
  useEffect(() => {
    if (!hydrated) return
    return window.knot?.onAssistantCall((tool, args) => answerCallRef.current(tool, args))
  }, [hydrated])

  useEffect(() => {
    const timer = window.setInterval(() => setClockTick((tick) => tick + 1), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = () => {
      const mode = data.preferences.theme
      const resolved = mode === 'system' ? (media.matches ? 'dark' : 'light') : mode
      document.documentElement.dataset.theme = resolved
      document.documentElement.style.colorScheme = resolved
      window.knot?.setTheme(mode).catch(() => showToast('Could not update the app theme.'))
    }
    applyTheme()
    media.addEventListener('change', applyTheme)
    return () => media.removeEventListener('change', applyTheme)
  }, [data.preferences.theme])

  const anyRunning = isRunning(data.stopwatch) || data.tasks.some((task) => isRunning(task.time))
  // Keeps the Stopwatch page's header total current while something runs.
  const headerNow = useNow(anyRunning && selectedView === 'stopwatch', 15_000)
  // The display stays awake while a running stopwatch is on screen, not once the window is hidden.
  const { hidden } = useActivity()
  useEffect(() => {
    const awake = anyRunning && selectedView === 'stopwatch' && !pageView && !hidden
    window.knot?.keepAwake?.(awake).catch(() => {})
    return () => { if (awake) window.knot?.keepAwake?.(false).catch(() => {}) }
  }, [anyRunning, selectedView, pageView, hidden])

  // Full screen asks for the whole screen (in Knot, the window's own full screen); leaving that
  // any way at all (Esc, the green button, ⌃⌘F) leaves the full-screen stopwatch too. A window
  // that was already full screen stays so.
  const enterStopwatchFull = () => {
    setStopwatchFull(true)
    setSelectedTaskId(null)
    setPageView(null)
    setUpdateOpen(false)
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.()?.catch(() => {})
  }
  const exitStopwatchFull = () => {
    setStopwatchFull(false)
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  }
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setStopwatchFull(false) }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  useEffect(() => {
    if (!hydrated || !window.knot) return
    window.knot.setLaunchAtLogin(data.preferences.launchAtLogin).catch(() => showToast('Could not update the login item.'))
  }, [data.preferences.launchAtLogin, hydrated])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (stopwatchFull) return // the full-screen stopwatch takes its own keys
      if (event.key.toLowerCase() === 'f' && !event.metaKey && !event.ctrlKey && !event.altKey && selectedView === 'stopwatch' && !query.trim()
        && !isTyping(event.target) && !createListOpen && !renameList && !confirmAction && !pageView) {
        event.preventDefault()
        enterStopwatchFull()
        return
      }
      if (event.metaKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
      if (event.metaKey && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        if (selectedView === 'completed' || selectedView === 'trash' || selectedView === 'calendar' || selectedView === 'stopwatch') return
        setPageView(null)
        const firstListId = [...data.lists].sort((a, b) => a.sortOrder - b.sortOrder)[0]?.id
        const selectedId = selectedView.startsWith('list:') ? selectedView.slice(5) : firstListId
        if (selectedId) setQuickAddListId(selectedId)
        else setCreateListOpen(true)
      }
      if (event.key === 'Escape') {
        if (createListOpen || renameList || confirmAction) return
        if (listMenu) { setListMenu(null); return }
        if (quickAddListId) { setQuickAddListId(null); return }
        if (selectedTaskId) { setSelectedTaskId(null); return }
        if (pageView) closeTaskPage()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirmAction, createListOpen, data.lists, listMenu, pageView, query, quickAddListId, renameList, selectedTaskId, selectedView, stopwatchFull])

  const sortedLists = useMemo(() => [...data.lists].sort((a, b) => a.sortOrder - b.sortOrder), [data.lists])
  const sortedTags = useMemo(() => sortTags(data.tags), [data.tags])
  const pageTask = pageView && pageView.view === selectedView ? data.tasks.find((task) => task.id === pageView.taskId && task.isPage) ?? null : null
  // A page that has gone (deleted, turned back into a task, another view picked) closes for good,
  // so restoring the task or coming back to the view doesn't reopen it.
  useEffect(() => { if (pageView && !pageTask) setPageView(null) }, [pageView, pageTask])
  // A page's details belong to the open page and go with it.
  const pickedTask = data.tasks.find((task) => task.id === selectedTaskId) ?? null
  const selectedTask = pickedTask?.isPage && pickedTask.id !== pageTask?.id ? null : pickedTask
  useEffect(() => { if (pickedTask && !selectedTask) setSelectedTaskId(null) }, [pickedTask, selectedTask])
  // A page opened from the keyboard hands focus back to the row it was opened from.
  const openedFrom = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (pageTask) return
    openedFrom.current?.focus({ preventScroll: true })
    openedFrom.current = null
  }, [pageTask === null])
  const openTaskPage = (taskId: string, view: ViewId = selectedView) => {
    const active = document.activeElement
    openedFrom.current = active instanceof HTMLElement && active.matches('.task-body:focus-visible') ? active : null
    setPageView({ taskId, view })
    setSelectedTaskId(null)
    setQuickAddListId(null)
  }
  const closeTaskPage = () => setPageView(null)
  // What a click on a task does in every view: a page opens, anything else shows its details.
  const openTask = (taskId: string) => {
    if (data.tasks.find((task) => task.id === taskId)?.isPage) openTaskPage(taskId)
    else setSelectedTaskId(taskId)
  }
  const makePage = (taskId: string) => {
    updateTask(taskId, { isPage: true })
    openTaskPage(taskId)
  }
  // Back to an ordinary task. Its notes and subtasks stay; the details carry on showing them.
  const unmakePage = (taskId: string) => {
    updateTask(taskId, { isPage: false })
    setPageView(null)
    showToast('Turned back into a task')
  }
  // From the sidebar a page opens over its own list, so Back goes to the list it belongs to.
  const openPageInList = (task: Task) => {
    const view: ViewId = task.listId ? `list:${task.listId}` : selectedView
    setSelectedView(view)
    setQuery('')
    openTaskPage(task.id, view)
  }

  const displayedTasks = useMemo(() => {
    const needle = query.trim().toLowerCase()
    let tasks = data.tasks.filter((task) => task.listId !== null)
    const tagNames = (task: Task) => data.tags.filter((tag) => task.tagIds.includes(tag.id)).map((tag) => tag.name).join(' ')
    if (needle) return tasks.filter((task) => `${task.title} ${pageText(task)} ${tagNames(task)}`.toLowerCase().includes(needle))
    tasks = tasks.filter((task) => !task.completed)
    if (selectedView === 'today') tasks = sortFocusDay(tasks.filter(isForToday), todayKey())
    else if (selectedView === 'starred') tasks = sortStarred(tasks.filter((task) => task.starred))
    else if (selectedView.startsWith('list:')) tasks = tasks.filter((task) => task.listId === selectedView.slice(5))
    return tasks
  }, [clockTick, data.tasks, data.tags, query, selectedView])

  const completedTasks = useMemo(() => data.tasks.filter((task) => task.listId !== null && task.completed), [data.tasks])
  const doneCounts = useMemo(() => completedTasks.reduce<Record<string, number>>((counts, task) => { if (task.listId) counts[task.listId] = (counts[task.listId] ?? 0) + 1; return counts }, {}), [completedTasks])
  const searching = Boolean(query.trim())
  useEffect(() => {
    if (stopwatchFull && (selectedView !== 'stopwatch' || searching)) exitStopwatchFull()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopwatchFull, selectedView, searching])
  const activeListId = selectedView.startsWith('list:') ? selectedView.slice(5) : null
  const activeList = sortedLists.find((list) => list.id === activeListId)

  const describePage = (): Page => {
    if (selectedView === 'completed') return { title: 'Completed', icon: <CheckCircle2 />, color: 'var(--c-done)', mode: 'smart' }
    if (selectedView === 'trash') return { title: 'Recently deleted', icon: <Trash2 />, color: 'var(--c-trash)', mode: 'smart' }
    if (searching) return { title: 'Search', icon: <Search />, color: 'var(--text-2)', subline: `${displayedTasks.length} ${displayedTasks.length === 1 ? 'result' : 'results'} for “${query.trim()}”`, mode: 'smart' }
    if (selectedView === 'all') return { title: 'All tasks', icon: <Inbox />, color: 'var(--c-all)', mode: 'board' }
    if (selectedView === 'today') return { title: 'Today', icon: <Sun />, color: 'var(--c-today)', subline: longDate.format(todayDate()), mode: 'smart' }
    if (selectedView === 'calendar') return { title: 'Calendar', icon: <CalendarDays />, color: 'var(--c-calendar)', subline: openTasksLabel(data.tasks.filter((task) => !task.completed).length), mode: 'smart' }
    if (selectedView === 'starred') return { title: 'Starred', icon: <Star fill="currentColor" />, color: 'var(--c-starred)', mode: 'smart' }
    if (selectedView === 'stopwatch') {
      // Working time only; breaks (between sessions, and on break-tagged tasks) are given apart.
      const day = dayBalance(data.tasks, data.stopwatch, data.tags, todayKey(), headerNow)
      const subline = day.work < 60 && day.tasks === 0 && day.breaks < 60 && !anyRunning
        ? 'Nothing timed yet today'
        : `Today ${formatSpent(day.work)}${day.tasks > 0 ? ` across ${day.tasks} ${day.tasks === 1 ? 'task' : 'tasks'}` : ''}${day.breaks >= 60 ? ` · ${formatSpent(day.breaks)} on breaks` : ''}`
      return { title: 'Stopwatch', icon: <Timer />, color: 'var(--c-timer)', subline, mode: 'smart' }
    }
    const open = activeList ? data.tasks.filter((task) => task.listId === activeList.id && !task.completed).length : 0
    const done = activeList ? doneCounts[activeList.id] ?? 0 : 0
    return { title: activeList?.name ?? 'List', icon: <ListRing color={activeList?.color ?? 'var(--accent)'} progress={listProgress(open, done)} />, color: activeList?.color, subline: openTasksLabel(open), mode: 'list' }
  }
  const page = describePage()
  // What a task added on the current view needs to show up there.
  const viewExtras: Partial<Task> = selectedView === 'today' ? { focusDates: [todayKey()] } : selectedView === 'starred' ? { starred: true } : {}

  const updatePreferences = (patch: Partial<KnotData['preferences']>) => setData((current) => ({ ...current, preferences: { ...current.preferences, ...patch } }))

  const addList = (name: string, color: string) => {
    const id = uid('list')
    setData((current) => ({ ...current, lists: [...current.lists, { id, name, color, createdAt: new Date().toISOString(), sortOrder: current.lists.length }] }))
    setSelectedView(`list:${id}`)
    setCreateListOpen(false)
    showToast(`${name} created`)
  }

  const addTask = (listId: string, title: string, openDetails = false, extras: Partial<Task> = {}) => {
    const task = { ...createTask(listId, title, 0), ...extras }
    setData((current) => ({
      ...current,
      tasks: [...current.tasks, { ...task, sortOrder: newTaskSortOrder(current.tasks, listId) }],
    }))
    if (task.isPage) openTaskPage(task.id)
    else if (openDetails) {
      setSelectedTaskId(task.id)
      setQuickAddListId(null)
    }
    showToast(task.isPage ? 'Page added' : 'Task added')
  }

  // A calendar-only task that loses its last day goes to Recently deleted (actions.ts).
  const announceIfDayless = (taskId: string, remainingDays: (task: Task) => number) => {
    const task = data.tasks.find((item) => item.id === taskId)
    if (!task || task.listId !== null || remainingDays(task) > 0) return
    setSelectedTaskId((current) => current === taskId ? null : current)
    showToast('Moved to Recently deleted')
  }

  const updateTask = (taskId: string, patch: Partial<Task>) => {
    if (patch.focusDates) announceIfDayless(taskId, () => patch.focusDates!.length)
    setData((current) => patchTask(current, taskId, patch))
  }

  const toggleStar = (taskId: string) => {
    const task = data.tasks.find((item) => item.id === taskId)
    if (task) updateTask(taskId, { starred: !task.starred })
  }

  // ----- Tags. New ones take the first palette colour no tag has yet.
  const createTag = (name: string): Tag => {
    const used = new Set(data.tags.map((tag) => tag.color))
    const tag: Tag = {
      id: uid('tag'),
      name: name.trim() || 'Untitled tag',
      color: palette.find((color) => !used.has(color)) ?? palette[data.tags.length % palette.length],
      isBreak: false,
      sortOrder: data.tags.reduce((order, item) => Math.max(order, item.sortOrder + 1), 0),
    }
    setData((current) => ({ ...current, tags: [...current.tags, tag] }))
    return tag
  }
  const updateTag = (tagId: string, patch: Partial<Pick<Tag, 'name' | 'color'>>) => setData((current) => ({
    ...current,
    tags: current.tags.map((tag) => tag.id === tagId ? { ...tag, ...patch } : tag),
  }))
  // The break tag stays: without it nothing could be marked as break time.
  const removeTag = (tagId: string) => {
    const tag = data.tags.find((item) => item.id === tagId)
    if (!tag || tag.isBreak) return
    const run = () => {
      setData((current) => removeTagFrom(current, tagId))
      showToast(`${tag.name} deleted`)
    }
    const used = data.tasks.filter((task) => task.tagIds.includes(tagId)).length
    if (used === 0) return run()
    setConfirmAction({
      title: 'Delete tag',
      message: `“${tag.name}” will be removed from ${used} ${used === 1 ? 'task' : 'tasks'}. The tasks stay.`,
      confirmLabel: 'Delete',
      run,
    })
  }
  const tagsApi: TagsApi = { tags: sortedTags, create: createTag, update: updateTag, remove: removeTag }

  // ----- Stopwatches. A target is a task id, or null for the open stopwatch. Only one runs at a time.
  const stopwatchName = (target: string | null) => target === null ? 'the open stopwatch' : `“${data.tasks.find((task) => task.id === target)?.title ?? 'task'}”`

  const startStopwatch = (target: string | null) => {
    const now = Date.now()
    setData((current) => startOn(current, target, now))
    setStopwatchTarget(target)
  }
  const pauseStopwatch = (target: string | null) => {
    const now = Date.now()
    setData((current) => withTrack(current, target, (track) => pauseTrack(track, now)))
  }
  // Changes go on `day` (the calendar passes the day it was made from), never on a future day.
  const adjustStopwatch = (target: string | null, seconds: number, day = todayKey()) => {
    const now = Date.now()
    const onDay = day < todayKey() ? day : todayKey()
    setData((current) => withTrack(current, target, (track) => setTotalSeconds(track, seconds, onDay, now)))
  }
  const resetStopwatch = (target: string | null) => {
    const track = trackOf(data, target)
    if (!track) return
    const run = () => setData((current) => withTrack(current, target, () => emptyTrack()))
    if (totalSeconds(track) < 60) return run()
    setConfirmAction({
      title: 'Reset stopwatch',
      message: `${formatSpent(totalSeconds(track))} on ${stopwatchName(target)} will be cleared.`,
      confirmLabel: 'Reset',
      run: () => { run(); showToast('Stopwatch reset') },
    })
  }
  // Opens the Stopwatch page on a task and starts it (or keeps it running).
  const openStopwatchFor = (taskId: string) => {
    startStopwatch(taskId)
    setSelectedView('stopwatch')
    setQuery('')
    setSelectedTaskId(null)
    setPageView(null)
    setQuickAddListId(null)
  }
  // A task made on the Stopwatch page is planned for today in the calendar and becomes what the
  // stopwatch shows, ready to start.
  const addStopwatchTask = (title: string, openDetails: boolean) => {
    const task = { ...createTask(null, title, 0), focusDates: [todayKey()] }
    setData((current) => ({ ...current, tasks: [...current.tasks, task] }))
    setStopwatchTarget(task.id)
    if (openDetails) setSelectedTaskId(task.id)
    showToast('Task added for today')
  }

  // Moves everything on the open stopwatch onto a task, then clears the open stopwatch.
  const moveOpenToTask = (taskId: string) => {
    const now = Date.now()
    const title = data.tasks.find((task) => task.id === taskId)?.title
    if (!title) return
    setData((current) => ({
      ...current,
      stopwatch: emptyTrack(),
      tasks: current.tasks.map((task) => task.id === taskId ? { ...task, time: mergeTracks(task.time, current.stopwatch, now) } : task),
    }))
    setStopwatchTarget(taskId)
    showToast(`Time moved to “${title}”`)
  }

  // Drops dragged calendar tasks on `day`, in order, at the spot `beforeTaskId` marks. Items
  // dragged from a day move off it; items from the tray or a deadline chip gain the day.
  const placeTasks = (items: { taskId: string; fromDay: string | null }[], day: string, beforeTaskId: string | null) => setData((current) => (
    items.reduce((next, item) => placeFocus(next, item.taskId, day, item.fromDay, beforeTaskId), current)
  ))

  // Copies tasks onto `day` as new, separate tasks: same title, list, tags and subtasks (unchecked),
  // nothing else, so time, notes and day outcomes stay with the originals.
  const copyTasksToDay = (taskIds: string[], day: string, beforeTaskId: string | null) => {
    const ids = [...new Set(taskIds)]
    setData((current) => ids.reduce((next, taskId) => {
      const source = next.tasks.find((task) => task.id === taskId)
      if (!source) return next
      const copy: Task = {
        ...createTask(source.listId, source.title, endSortOrder(next.tasks, source.listId)),
        tagIds: [...source.tagIds],
        page: copyPage(source.page, false),
        isPage: source.isPage,
      }
      return placeFocus({ ...next, tasks: [...next.tasks, copy] }, copy.id, day, null, beforeTaskId)
    }, current))
    showToast(ids.length === 1 ? 'Task copied' : `${ids.length} tasks copied`)
  }

  // Drag-to-reorder on the Today and Starred pages. The moved task lands before `beforeTaskId`
  // (null appends) and every task on the page gets an explicit position so the order sticks.
  const reorderView = (
    taskId: string,
    beforeTaskId: string | null,
    members: (task: Task) => boolean,
    ordered: (tasks: Task[]) => Task[],
    place: (task: Task, position: number) => Task,
  ) => setData((current) => {
    const moving = current.tasks.find((task) => task.id === taskId)
    if (!moving || !members(moving)) return current
    const peers = ordered(current.tasks.filter((task) => task.listId !== null && !task.completed && members(task))).filter((task) => task.id !== taskId)
    const rawIndex = beforeTaskId === null ? peers.length : peers.findIndex((task) => task.id === beforeTaskId)
    peers.splice(rawIndex < 0 ? peers.length : rawIndex, 0, moving)
    const orderOf = new Map(peers.map((task, position) => [task.id, position]))
    return { ...current, tasks: current.tasks.map((task) => { const position = orderOf.get(task.id); return position === undefined ? task : place(task, position) }) }
  })
  const reorderToday = (taskId: string, beforeTaskId: string | null) => {
    const today = todayKey()
    reorderView(taskId, beforeTaskId, isForToday, (tasks) => sortFocusDay(tasks, today), (task, position) => ({ ...task, focusOrder: { ...task.focusOrder, [today]: position } }))
  }
  const reorderStarred = (taskId: string, beforeTaskId: string | null) => reorderView(taskId, beforeTaskId, (task) => task.starred, sortStarred, (task, position) => ({ ...task, starredOrder: position }))

  const removeFocusDate = (taskId: string, day: string) => {
    announceIfDayless(taskId, (task) => task.focusDates.filter((item) => item !== day).length)
    setData((current) => removeFocusDay(current, taskId, day))
  }

  const setFocusStatus = (taskId: string, day: string, status: FocusStatus | null) => setData((current) => markFocusDay(current, taskId, day, status))

  // The Stopwatch page's check: done for today, the same as ticking the task's chip on today in
  // the calendar. A task timed today but not planned for today gets today as a focus day so the
  // mark has a day to live on. Unticking a task completed elsewhere reopens it.
  const setDoneToday = (taskId: string, done: boolean) => {
    const task = data.tasks.find((item) => item.id === taskId)
    if (!task) return
    if (!done && task.completed) completeTask(taskId, false)
    setData((current) => markDoneToday(current, taskId, done))
  }

  // The Stopwatch page's Today list hands back its rows in their new order.
  const reorderStopwatch = (taskIds: string[]) => {
    const orderOf = new Map(taskIds.map((id, position) => [id, position]))
    setData((current) => ({ ...current, tasks: current.tasks.map((task) => { const position = orderOf.get(task.id); return position === undefined ? task : { ...task, stopwatchOrder: position } }) }))
  }

  const addTaskOnDay = (day: string, title: string) => {
    const task = { ...createTask(null, title, 0), focusDates: [day] }
    setData((current) => ({ ...current, tasks: [...current.tasks, task] }))
    showToast('Added to calendar only')
  }

  const renameListById = (listId: string, name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return
    setData((current) => ({ ...current, lists: current.lists.map((list) => list.id === listId ? { ...list, name: trimmed } : list) }))
  }

  const toggleSubtask = (taskId: string, subtaskId: string) => {
    setData((current) => ({
      ...current,
      tasks: current.tasks.map((task) => task.id === taskId
        ? { ...task, page: toggleSubtaskIn(task.page, subtaskId) }
        : task),
    }))
  }

  const setSubtaskDate = (taskId: string, subtaskId: string, date: string | null) => {
    setData((current) => ({
      ...current,
      tasks: current.tasks.map((task) => task.id === taskId
        ? { ...task, page: setSubtaskDateIn(task.page, subtaskId, date) }
        : task),
    }))
  }

  const completeTask = (taskId: string, completed: boolean) => {
    setData((current) => setCompleted(current, taskId, completed))
    const calendarOnly = data.tasks.find((task) => task.id === taskId)?.listId === null
    showToast(completed ? (calendarOnly ? 'Task completed' : 'Moved to Completed') : 'Task reopened')
  }

  const deleteTask = (taskId: string) => {
    setData((current) => trashTask(current, taskId))
    setSelectedTaskId((current) => current === taskId ? null : current)
    showToast('Moved to Recently deleted')
  }

  const restoreTask = (taskId: string) => {
    setData((current) => restoreFromTrash(current, taskId))
    showToast('Task restored')
  }

  const purgeTask = (taskId: string) => {
    const entry = data.trash.find((item) => item.task.id === taskId)
    if (!entry) return
    setConfirmAction({
      title: 'Delete forever',
      message: `“${entry.task.title}” will be removed for good. This cannot be undone.`,
      confirmLabel: 'Delete forever',
      run: () => {
        setData((current) => ({ ...current, trash: current.trash.filter((item) => item.task.id !== taskId) }))
        showToast('Task deleted forever')
      },
    })
  }

  const clearCompleted = () => {
    // Only what the Completed page shows; finished calendar-only tasks stay on the calendar.
    const cleared = (task: Task) => task.completed && task.listId !== null
    const count = data.tasks.filter(cleared).length
    if (count === 0) return
    setConfirmAction({
      title: 'Clear completed',
      message: `${count} completed ${count === 1 ? 'task moves' : 'tasks move'} to Recently deleted.`,
      confirmLabel: 'Clear',
      run: () => {
        setData((current) => ({
          ...current,
          tasks: current.tasks.filter((task) => !cleared(task)),
          trash: [...current.tasks.filter(cleared).map((task) => makeTrashEntry(task, current.lists)), ...current.trash],
        }))
        showToast('Completed tasks cleared')
      },
    })
  }

  const emptyTrash = () => {
    if (data.trash.length === 0) return
    setConfirmAction({
      title: 'Empty Recently deleted',
      message: `${data.trash.length} ${data.trash.length === 1 ? 'task' : 'tasks'} will be removed for good. This cannot be undone.`,
      confirmLabel: 'Empty',
      run: () => {
        setData((current) => ({ ...current, trash: [] }))
        showToast('Recently deleted is empty')
      },
    })
  }

  const moveTask = (taskId: string, targetListId: string, beforeTaskId?: string) => setData((current) => moveTaskTo(current, taskId, targetListId, beforeTaskId))

  const moveList = (listId: string, beforeListId?: string) => {
    setData((current) => {
      const moving = current.lists.find((list) => list.id === listId)
      if (!moving) return current
      const ordered = [...current.lists].sort((a, b) => a.sortOrder - b.sortOrder).filter((list) => list.id !== listId)
      const rawIndex = beforeListId ? ordered.findIndex((list) => list.id === beforeListId) : ordered.length
      ordered.splice(rawIndex < 0 ? ordered.length : rawIndex, 0, moving)
      const orderOf = new Map(ordered.map((list, position) => [list.id, position]))
      return { ...current, lists: current.lists.map((list) => ({ ...list, sortOrder: orderOf.get(list.id) ?? list.sortOrder })) }
    })
  }

  const deleteList = (list: TaskList) => {
    setListMenu(null)
    setConfirmAction({
      title: 'Delete list',
      message: `“${list.name}” will be deleted. Its tasks move to Recently deleted.`,
      confirmLabel: 'Delete',
      run: () => {
        setData((current) => removeListFrom(current, list.id))
        if (selectedView === `list:${list.id}`) setSelectedView('all')
        if (selectedTask?.listId === list.id) setSelectedTaskId(null)
        showToast(`${list.name} deleted`)
      },
    })
  }

  const setTheme = (theme: ThemeMode) => {
    if (theme === data.preferences.theme) return
    updatePreferences({ theme })
    showToast(theme === 'system' ? 'Appearance follows your Mac' : theme === 'light' ? 'Light appearance' : 'Dark appearance')
  }

  const exportData = async () => {
    try {
      if (await window.knot?.exportData(data)) showToast('Data exported')
    } catch {
      showToast('Could not export data.')
    }
  }

  const importData = async () => {
    let imported: KnotData | null
    try {
      const file = await window.knot?.importData()
      if (file == null) return
      // Only Knot's own export format; the current preferences (appearance, login item) stay.
      const isExport = typeof file === 'object' && (file as { version?: unknown }).version === 1 && Array.isArray((file as { tasks?: unknown }).tasks)
      const normalized = isExport ? normalizeData(file) : null
      imported = normalized && { ...normalized, preferences: data.preferences }
    } catch {
      imported = null
    }
    if (!imported) {
      showToast('That file is not a Knot backup.')
      return
    }
    const next = imported
    setConfirmAction({
      title: 'Import data',
      message: `Your lists and tasks will be replaced by the ${next.tasks.length} ${next.tasks.length === 1 ? 'task' : 'tasks'} in this file. A copy of your current data is kept in Knot’s Backups folder.`,
      confirmLabel: 'Replace',
      run: async () => {
        try {
          await window.knot?.snapshotBeforeImport()
        } catch {
          showToast('Could not back up current data, so nothing was imported.')
          return
        }
        setData(next)
        setStopwatchTarget(next.tasks.find((task) => isRunning(task.time))?.id ?? null)
        setSelectedView('all')
        setSelectedTaskId(null)
        setPageView(null)
        showToast('Data imported')
      },
    })
  }

  const openListMenu = (list: TaskList, anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect()
    const width = 172
    const height = 132
    const x = Math.max(8, Math.min(rect.right + 4, window.innerWidth - width - 8))
    const y = Math.max(8, Math.min(rect.top, window.innerHeight - height - 8))
    setListMenu((current) => current?.list.id === list.id ? null : { list, x, y })
  }

  const openList = (listId: string) => {
    setSelectedView(`list:${listId}`)
    setQuery('')
    setQuickAddListId(null)
    setPageView(null)
  }

  if (!hydrated) return <div className="splash"><img src="./icon.png" alt="" /><span>Loading Knot</span></div>

  // While a page covers the view, the view is kept exactly as it was last drawn: nothing in it can be
  // seen, and drawing a month of chips again for every letter typed on the page would slow the typing.
  const viewNode = (
    <TagsContext.Provider value={tagsApi}>
      <Header
        title={page.title}
        subline={page.subline}
        icon={page.icon}
        color={page.color}
        sortMode={data.preferences.sortMode}
        showSort={page.mode !== 'smart' || selectedView === 'today' || selectedView === 'starred'}
        onSort={(sortMode) => updatePreferences({ sortMode })}
        onRenameTitle={!searching && activeList ? (name) => renameListById(activeList.id, name) : undefined}
        aside={selectedView === 'stopwatch' && !searching ? (
          <button className="topbar-button" onClick={enterStopwatchFull} title="Show only the stopwatch, filling the screen (F)"><Maximize2 size={14} /><span>Full screen</span></button>
        ) : undefined}
      />
      {selectedView === 'completed' ? <Completed tasks={completedTasks} lists={sortedLists} onOpen={openTask} onReopen={(taskId) => completeTask(taskId, false)} onDelete={deleteTask} onSetTimeSpent={adjustStopwatch} onStopwatch={openStopwatchFor} onClear={clearCompleted} />
        : selectedView === 'trash' ? <Trash entries={data.trash} onRestore={restoreTask} onPurge={purgeTask} onEmpty={emptyTrash} />
        : selectedView === 'stopwatch' && !searching ? <StopwatchPage
          tasks={data.tasks}
          lists={sortedLists}
          open={data.stopwatch}
          target={stopwatchTarget}
          onTarget={setStopwatchTarget}
          onStart={startStopwatch}
          onPause={pauseStopwatch}
          onReset={resetStopwatch}
          onAdjust={adjustStopwatch}
          onMoveOpenToTask={moveOpenToTask}
          onOpenTask={openTask}
          onAddTask={addStopwatchTask}
          onSetTags={(taskId, tagIds) => updateTask(taskId, { tagIds })}
          onSetDone={setDoneToday}
          onReorder={reorderStopwatch}
          fullScreen={stopwatchFull}
          onExitFullScreen={exitStopwatchFull}
        />
        : selectedView === 'calendar' && !searching ? <CalendarPage
          tasks={data.tasks}
          lists={sortedLists}
          stopwatch={data.stopwatch}
          onOpenTask={openTask}
          onRenameTask={(taskId, title) => updateTask(taskId, { title })}
          onSetTimeSpent={adjustStopwatch}
          onStopwatch={openStopwatchFor}
          onPlaceTasks={placeTasks}
          onCopyTasks={copyTasksToDay}
          onRemoveFocusDate={removeFocusDate}
          onSetFocusStatus={setFocusStatus}
          onToggleSubtask={toggleSubtask}
          onSetSubtaskDate={setSubtaskDate}
          onAddTaskOnDay={addTaskOnDay}
          onAddTask={(title, listId, extras) => { const target = listId ?? sortedLists[0]?.id; if (target) addTask(target, title, false, extras); else setCreateListOpen(true) }}
        /> : <Board
          mode={page.mode}
          lists={sortedLists}
          tasks={displayedTasks}
          activeListId={activeListId}
          doneCounts={doneCounts}
          emptyIcon={page.icon}
          sortMode={data.preferences.sortMode}
          quickAddListId={quickAddListId}
          quickAddEnabled={page.mode === 'list' || (!searching && (selectedView === 'today' || selectedView === 'starred'))}
          onQuickAddList={setQuickAddListId}
          onAddTask={(listId, title, openDetails) => addTask(listId, title, openDetails, viewExtras)}
          onAddPage={(listId, title) => addTask(listId, title, false, { ...viewExtras, isPage: true })}
          onOpenTask={openTask}
          onMakePage={makePage}
          onCompleteTask={completeTask}
          onToggleSubtask={toggleSubtask}
          onStarTask={toggleStar}
          onDeleteTask={deleteTask}
          onSetDueTask={(taskId, dueAt) => updateTask(taskId, { dueAt })}
          onSetTimeSpentTask={adjustStopwatch}
          onStopwatchTask={openStopwatchFor}
          onRenameTask={(taskId, title) => updateTask(taskId, { title })}
          onRenameList={renameListById}
          onListMenu={openListMenu}
          onMoveTask={moveTask}
          onReorderTask={searching ? undefined : selectedView === 'today' ? reorderToday : selectedView === 'starred' ? reorderStarred : undefined}
          onMoveList={moveList}
          onCreateList={() => setCreateListOpen(true)}
        />}
    </TagsContext.Provider>
  )
  if (!pageTask || heldView.current.view !== selectedView) heldView.current = { view: selectedView, node: viewNode }

  return (
    <TagsContext.Provider value={tagsApi}>
      <div
        className={`app-shell ${data.preferences.sidebarCollapsed ? 'sidebar-collapsed' : ''} ${activeList ? 'is-accented' : ''}`}
        style={activeList ? { '--list-accent': activeList.color } as React.CSSProperties : undefined}
        onMouseDown={() => listMenu && setListMenu(null)}
      >
        <Sidebar
          collapsed={data.preferences.sidebarCollapsed}
          lists={sortedLists}
          tasks={data.tasks}
          stopwatch={data.stopwatch}
          selectedView={selectedView}
          openPageId={pageTask?.id ?? null}
          onOpenPage={openPageInList}
          completedCount={completedTasks.length}
          trashCount={data.trash.length}
          launchAtLogin={data.preferences.launchAtLogin}
          theme={data.preferences.theme}
          query={query}
          searchRef={searchRef}
          onQuery={(value) => { setQuery(value); if (value.trim()) setPageView(null); if (value.trim() && (selectedView === 'trash' || selectedView === 'completed')) setSelectedView('all') }}
          onSelect={(view) => { setSelectedView(view); setQuery(''); setQuickAddListId(null); setPageView(null) }}
          onCreateList={() => setCreateListOpen(true)}
          onListMenu={openListMenu}
          onRenameList={renameListById}
          onToggle={() => updatePreferences({ sidebarCollapsed: !data.preferences.sidebarCollapsed })}
          onLaunchAtLogin={(launchAtLogin) => { updatePreferences({ launchAtLogin }); showToast(launchAtLogin ? 'Knot will open when you log in' : 'Open at login turned off') }}
          onTheme={setTheme}
          onExport={window.knot ? exportData : undefined}
          onImport={window.knot ? importData : undefined}
          sync={sync.config ? sync.status : undefined}
          onPhone={() => setPhoneOpen(true)}
          claude={claude}
          updates={updates}
          onShowUpdate={() => setUpdateOpen(true)}
        />
        <section className="workspace">
          <UpdateNotice updates={updates} open={updateOpen} onOpen={setUpdateOpen} stopwatchRunning={anyRunning} />
          {pageTask && <TaskPage
            key={pageTask.id}
            task={pageTask}
            lists={sortedLists}
            backLabel={page.title}
            onBack={closeTaskPage}
            onDetails={() => setSelectedTaskId(pageTask.id)}
            onUpdate={(patch) => updateTask(pageTask.id, patch)}
            onComplete={(completed) => completeTask(pageTask.id, completed)}
          />}
          {/* The view waits behind an open page, so Back finds its month, scroll and folds as they were.
              The Stopwatch goes instead: its water has no reason to keep going unseen. */}
          {!(pageTask && selectedView === 'stopwatch') && <Activity mode={pageTask ? 'hidden' : 'visible'}>{heldView.current.node}</Activity>}
        </section>

        {selectedTask && <><button className="panel-scrim" onClick={() => setSelectedTaskId(null)} aria-label="Close details" /><TaskPanel task={selectedTask} lists={sortedLists} onMakePage={() => makePage(selectedTask.id)} onUnmakePage={() => unmakePage(selectedTask.id)} onStopwatch={() => openStopwatchFor(selectedTask.id)} onSetTimeSpent={(seconds) => adjustStopwatch(selectedTask.id, seconds)} onUpdate={(patch) => {
          if (patch.listId && patch.listId !== selectedTask.listId) {
            moveTask(selectedTask.id, patch.listId)
            // A page open over its list goes to the new list with it, so Back still leads to it.
            if (pageTask && selectedView === `list:${selectedTask.listId}`) {
              setSelectedView(`list:${patch.listId}`)
              setPageView({ taskId: pageTask.id, view: `list:${patch.listId}` })
            }
          } else updateTask(selectedTask.id, patch)
        }} onComplete={(completed) => completeTask(selectedTask.id, completed)} onDelete={() => deleteTask(selectedTask.id)} onClose={() => setSelectedTaskId(null)} /></>}

        {phoneOpen && sync.config && <PhoneModal config={sync.config} status={sync.status} onClose={() => setPhoneOpen(false)} />}
        {createListOpen && <CreateListModal onClose={() => setCreateListOpen(false)} onCreate={addList} />}
        {confirmAction && <ConfirmModal title={confirmAction.title} message={confirmAction.message} confirmLabel={confirmAction.confirmLabel} onCancel={() => setConfirmAction(null)} onConfirm={() => { confirmAction.run(); setConfirmAction(null) }} />}
        {renameList && <RenameListModal initialName={renameList.name} onClose={() => setRenameList(null)} onRename={(name) => { renameListById(renameList.id, name); setRenameList(null); showToast('List renamed') }} />}

        {listMenu && (
          <div className="context-menu" role="menu" aria-label={`Options for ${listMenu.list.name}`} style={{ left: listMenu.x, top: listMenu.y }} onMouseDown={(event) => event.stopPropagation()}>
            <button role="menuitem" autoFocus onClick={() => { setRenameList(listMenu.list); setListMenu(null) }}><Pencil size={14} />Rename</button>
            <button role="menuitem" onClick={() => { openList(listMenu.list.id); setListMenu(null) }}><FolderOpen size={14} />Open list</button>
            <span />
            <button role="menuitem" className="danger" onClick={() => deleteList(listMenu.list)}><Trash2 size={14} />Delete list</button>
          </div>
        )}

        {toast && <div className="toast"><CheckCircle2 size={16} />{toast}</div>}
      </div>
    </TagsContext.Provider>
  )
}

export default App
