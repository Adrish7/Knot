import { createContext, useContext } from 'react'
import { setSubtaskDateIn, toggleSubtaskIn } from '../src/page'
import { createTask, uid } from '../src/data'
import { pauseTrack } from '../src/time'
import { markDoneToday, markFocusDay, newTaskSortOrder, patchTask, placeFocus, removeListFrom, restoreFromTrash, setCompleted, startOn, trashTask, withTrack } from '../src/actions'
import type { FocusStatus, KnotData, Task, TaskList } from '../src/types'
import type { Knot } from './useKnot'

// Where the app can be: a tab, with screens opened one on top of another.
export type Tab = 'today' | 'calendar' | 'lists' | 'stopwatch'
export type Screen =
  | { kind: 'task'; id: string }
  | { kind: 'list'; id: string }
  | { kind: 'view'; view: 'starred' | 'completed' | 'trash' }
  | { kind: 'settings' }

export interface NewTask { title: string; listId: string | null; day: string | null; isPage?: boolean; starred?: boolean }
export interface Note { text: string; undo?: () => void }

export interface Api {
  data: KnotData
  open: (screen: Screen) => void
  back: () => void
  say: (note: Note) => void
  add: (task: NewTask) => string
  patch: (id: string, patch: Partial<Task>) => void
  complete: (id: string, completed: boolean) => void
  markDay: (id: string, day: string, status: FocusStatus | null) => void
  markToday: (id: string, done: boolean) => void
  toggleSubtask: (id: string, line: string) => void
  setSubtaskDate: (id: string, line: string, date: string | null) => void
  remove: (id: string) => void
  restore: (id: string) => void
  start: (id: string | null) => void
  pause: (id: string | null) => void
  addList: (name: string, color: string) => string
  patchList: (id: string, patch: Partial<Pick<TaskList, 'name' | 'color'>>) => void
  removeList: (id: string) => void
}

export const ApiContext = createContext<Api | null>(null)
export function useApi() {
  const api = useContext(ApiContext)
  if (!api) throw new Error('No data')
  return api
}

// What the screens can do to the data. The same functions the Mac app uses decide what each means.
export function changes({ latest, setData }: Pick<Knot, 'latest' | 'setData'>, say: (note: Note) => void): Omit<Api, 'data' | 'open' | 'back' | 'say'> {
  const taskOf = (id: string) => latest.current.tasks.find((task) => task.id === id)
  const inTask = (id: string, change: (task: Task) => Task) => setData((current) => ({ ...current, tasks: current.tasks.map((task) => task.id === id ? change(task) : task) }))
  const restore = (id: string) => setData((current) => restoreFromTrash(current, id))
  return {
    add: ({ title, listId, day, isPage = false, starred = false }) => {
      const task: Task = { ...createTask(listId, title, 0), isPage, starred }
      setData((current) => {
        const next = { ...current, tasks: [...current.tasks, { ...task, sortOrder: listId ? newTaskSortOrder(current.tasks, listId) : 0, focusDates: day ? [day] : [] }] }
        return day ? placeFocus(next, task.id, day, null, null) : next
      })
      return task.id
    },
    patch: (id, patch) => {
      const task = taskOf(id)
      setData((current) => patchTask(current, id, patch))
      if (task && !taskOf(id)) say({ text: 'Moved to Recently deleted', undo: () => restore(id) })
    },
    complete: (id, completed) => {
      const before = latest.current.tasks
      setData((current) => setCompleted(current, id, completed))
      // Undo takes back this one tick, and the next copy a repeating task made, and nothing else.
      const made = latest.current.tasks.filter((task) => !before.some((item) => item.id === task.id)).map((task) => task.id)
      say(completed
        ? { text: 'Completed', undo: () => { setData((current) => setCompleted({ ...current, tasks: current.tasks.filter((task) => !made.includes(task.id)) }, id, false)) } }
        : { text: 'Task reopened' })
    },
    markDay: (id, day, status) => setData((current) => markFocusDay(current, id, day, status)),
    markToday: (id, done) => {
      if (!done && taskOf(id)?.completed) setData((current) => setCompleted(current, id, false))
      setData((current) => markDoneToday(current, id, done))
    },
    toggleSubtask: (id, line) => inTask(id, (task) => ({ ...task, page: toggleSubtaskIn(task.page, line) })),
    setSubtaskDate: (id, line, date) => inTask(id, (task) => ({ ...task, page: setSubtaskDateIn(task.page, line, date) })),
    remove: (id) => {
      setData((current) => trashTask(current, id))
      say({ text: 'Moved to Recently deleted', undo: () => restore(id) })
    },
    restore: (id) => { restore(id); say({ text: 'Task restored' }) },
    start: (id) => setData((current) => startOn(current, id, Date.now())),
    pause: (id) => setData((current) => withTrack(current, id, (track) => pauseTrack(track, Date.now()))),
    addList: (name, color) => {
      const id = uid('list')
      setData((current) => ({ ...current, lists: [...current.lists, { id, name, color, createdAt: new Date().toISOString(), sortOrder: current.lists.reduce((order, list) => Math.max(order, list.sortOrder + 1), 0) }] }))
      return id
    },
    patchList: (id, patch) => setData((current) => ({ ...current, lists: current.lists.map((list) => list.id === id ? { ...list, ...patch } : list) })),
    removeList: (id) => setData((current) => removeListFrom(current, id)),
  }
}

export const isDoneOn = (task: Task, day: string) => task.completed || task.focusStatus[day] === 'done'
