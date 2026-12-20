import { dateKey, dayKeyOf, todayDate, todayKey } from './format'
import { emptySanctuary, normalizeSanctuary } from './sanctuary'
import { emptyTrack, isRunning, pauseTrack, runningSince } from './time'
import type { DeletedTask, FocusStatus, KnotData, PageLine, Preferences, Recurrence, SortMode, Tag, Task, TaskList, ThemeMode, TimeSession, TimeTrack } from './types'

export const TRASH_RETENTION_DAYS = 30

export const palette = ['#e5484d', '#f76b15', '#e0a100', '#30a46c', '#12a594', '#0c9cc4', '#3b82f6', '#5b5bd6', '#8e4ec6', '#d6409f', '#a07553', '#64748b']
// Colours from the retired 2026-07 palette map onto the current palette by position, so lists
// created under the old look pick up their equivalent colour without any other data change.
const retiredPalette = ['#6d8a64', '#b3714e', '#5f81a6', '#9d6f98', '#b16a7c', '#4f8f86', '#ab8d52', '#8f8a4e', '#a85c50', '#7379a8', '#8d7b68', '#6f7f88']
function currentColor(color: string) {
  const index = retiredPalette.indexOf(color.toLowerCase())
  return index === -1 ? color : palette[index]
}
const recurrences: Recurrence[] = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly']
const sortModes: SortMode[] = ['manual', 'date', 'starred']
const themes: ThemeMode[] = ['light', 'dark', 'system']

export function createDefaultPreferences(): Preferences {
  return {
    // Dark is the out-of-the-box appearance; a saved choice of light, dark or system always wins.
    theme: 'dark',
    sortMode: 'manual',
    sidebarCollapsed: false,
    launchAtLogin: false,
    sanctuary: true,
  }
}

// Every workspace starts with these; the break tag can be renamed and recoloured but not deleted.
export function createDefaultTags(): Tag[] {
  return [
    { id: uid('tag'), name: 'Productive', color: palette[3], isBreak: false, sortOrder: 0 },
    createBreakTag(1),
    { id: uid('tag'), name: 'Relaxing', color: palette[5], isBreak: false, sortOrder: 2 },
  ]
}

function createBreakTag(sortOrder: number): Tag {
  return { id: uid('tag'), name: 'Break', color: palette[2], isBreak: true, sortOrder }
}

export function uid(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`
}

function isoDate(daysFromNow: number, hour = 17, minute = 0) {
  const date = new Date()
  date.setDate(date.getDate() + daysFromNow)
  date.setHours(hour, minute, 0, 0)
  return date.toISOString()
}

function dayKey(daysFromNow: number) {
  const date = todayDate()
  date.setDate(date.getDate() + daysFromNow)
  return dateKey(date)
}

// Tasks in the order the user arranged them; tasks never arranged (no position) keep
// their original relative order after the arranged ones.
function sortByPosition(tasks: Task[], position: (task: Task) => number | null | undefined): Task[] {
  const rank = (task: Task) => position(task) ?? Number.POSITIVE_INFINITY
  return [...tasks].sort((a, b) => {
    const [left, right] = [rank(a), rank(b)]
    return left === right ? 0 : left - right
  })
}

export function sortFocusDay(tasks: Task[], day: string) {
  return sortByPosition(tasks, (task) => task.focusOrder[day])
}

export function sortStarred(tasks: Task[]) {
  return sortByPosition(tasks, (task) => task.starredOrder)
}

export function sortStopwatch(tasks: Task[]) {
  return sortByPosition(tasks, (task) => task.stopwatchOrder)
}

// Soonest due date first; tasks without one follow in their manual order.
export function compareByDue(a: Task, b: Task) {
  if (!a.dueAt && !b.dueAt) return a.sortOrder - b.sortOrder
  if (!a.dueAt) return 1
  if (!b.dueAt) return -1
  return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()
}

export function createTask(listId: string | null, title: string, sortOrder: number): Task {
  return {
    id: uid('task'),
    listId,
    title: title.trim(),
    page: [],
    isPage: false,
    dueAt: null,
    focusDates: [],
    focusStatus: {},
    focusOrder: {},
    starredOrder: null,
    stopwatchOrder: null,
    reminderAt: null,
    recurrence: 'none',
    starred: false,
    completed: false,
    completedAt: null,
    createdAt: new Date().toISOString(),
    sortOrder,
    tagIds: [],
    time: emptyTrack(),
  }
}

export function createSeedData(): KnotData {
  const now = new Date().toISOString()
  const focusId = uid('list')
  const personalId = uid('list')
  const somedayId = uid('list')
  const make = (listId: string, title: string, order: number, extra: Partial<Task> = {}) => ({
    ...createTask(listId, title, order),
    ...extra,
  })

  return {
    version: 1,
    lists: [
      { id: focusId, name: 'This week', color: palette[6], createdAt: now, sortOrder: 0 },
      { id: personalId, name: 'Personal', color: palette[3], createdAt: now, sortOrder: 1 },
      { id: somedayId, name: 'Ideas', color: palette[8], createdAt: now, sortOrder: 2 },
    ],
    tasks: [
      make(focusId, 'Shape the week', 0, {
        page: [
          { id: uid('line'), kind: 'text', text: 'Choose the three outcomes that would make this week feel complete.' },
          { id: uid('line'), kind: 'subtask', text: 'Review calendar', completed: true, date: null },
          { id: uid('line'), kind: 'subtask', text: 'Choose top three outcomes', completed: false, date: dayKey(0) },
        ],
        dueAt: isoDate(0, 18),
        focusDates: [dayKey(0)],
        starred: true,
      }),
      make(focusId, 'Send the project update', 1, { dueAt: isoDate(1, 16, 30), focusDates: [dayKey(0), dayKey(1)] }),
      make(focusId, 'Friday weekly review', 2, { dueAt: isoDate(3, 17), recurrence: 'weekly' }),
      make(personalId, 'Book a table for Saturday', 0, { dueAt: isoDate(2, 19) }),
      make(personalId, 'Water the plants', 1, { recurrence: 'weekly' }),
      make(somedayId, 'Plan a screen-free Sunday', 0, {
        isPage: true,
        page: [
          { id: uid('line'), kind: 'text', text: 'Walk, a good lunch, and the book on the nightstand.' },
          { id: uid('line'), kind: 'subtask', text: 'Pick a walking route', completed: true, date: null },
          { id: uid('line'), kind: 'subtask', text: 'Buy things for lunch', completed: false, date: dayKey(2) },
          { id: uid('line'), kind: 'subtask', text: 'Leave the phone in a drawer', completed: false, date: null },
        ],
      }),
      make(somedayId, 'Learn to make fresh pasta', 1),
    ],
    tags: createDefaultTags(),
    trash: [],
    stopwatch: emptyTrack(),
    sanctuary: emptySanctuary(),
    preferences: createDefaultPreferences(),
  }
}

export function normalizeData(value: unknown): KnotData | null {
  if (!isRecord(value) || !Array.isArray(value.lists)) return null

  const now = new Date().toISOString()
  const listIds = new Set<string>()
  const lists = value.lists.flatMap((candidate, index): TaskList[] => {
    if (!isRecord(candidate) || typeof candidate.id !== 'string' || !candidate.id.trim() || listIds.has(candidate.id)) return []
    listIds.add(candidate.id)
    return [{
      id: candidate.id,
      name: cleanText(candidate.name) || 'Untitled list',
      color: currentColor(cleanText(candidate.color)) || palette[index % palette.length],
      createdAt: validIso(candidate.createdAt) || now,
      sortOrder: finiteNumber(candidate.sortOrder, index),
    }]
  })

  const tags = normalizeTags(value.tags)
  const tagIds = new Set(tags.map((tag) => tag.id))

  const taskIds = new Set<string>()
  const rawTasks = Array.isArray(value.tasks) ? value.tasks : []
  let recoveredListId: string | null = null
  const recoveryList = () => {
    if (recoveredListId) return recoveredListId
    recoveredListId = lists[0]?.id ?? uid('list')
    if (lists.length === 0) {
      lists.push({ id: recoveredListId, name: 'Recovered tasks', color: palette[0], createdAt: now, sortOrder: 0 })
      listIds.add(recoveredListId)
    }
    return recoveredListId
  }
  const tasks = rawTasks.flatMap((candidate, index): Task[] => {
    if (!isRecord(candidate) || typeof candidate.id !== 'string' || !candidate.id.trim() || taskIds.has(candidate.id)) return []
    const listId = candidate.listId === null
      ? null
      : typeof candidate.listId === 'string' && listIds.has(candidate.listId)
        ? candidate.listId
        : recoveryList()
    const task = normalizeTask(candidate, listId, index, now, tagIds)
    if (task.listId === null && task.focusDates.length === 0) return []
    taskIds.add(candidate.id)
    return [task]
  })

  const rawTrash = Array.isArray(value.trash) ? value.trash : []
  const trashIds = new Set<string>()
  const cutoff = Date.now() - TRASH_RETENTION_DAYS * 86_400_000
  const trash = rawTrash.flatMap((entry, index): DeletedTask[] => {
    if (!isRecord(entry) || !isRecord(entry.task)) return []
    const candidate = entry.task
    if (typeof candidate.id !== 'string' || !candidate.id.trim() || trashIds.has(candidate.id) || taskIds.has(candidate.id)) return []
    const deletedAt = validIso(entry.deletedAt) || now
    if (new Date(deletedAt).getTime() < cutoff) return []
    trashIds.add(candidate.id)
    const listId = candidate.listId === null ? null : typeof candidate.listId === 'string' ? candidate.listId : ''
    return [{
      task: normalizeTask(candidate, listId, index, now, tagIds),
      listName: cleanText(entry.listName) || 'Untitled list',
      deletedAt,
    }]
  })

  // Only one stopwatch runs at a time: the one started last keeps running and any other stops when
  // it started. Nothing in Recently deleted runs; it stops when it was deleted.
  let stopwatch = normalizeTrack(value.stopwatch, undefined, todayKey())
  const latestStart = Math.max(runningSince(stopwatch) ?? -Infinity, ...tasks.map((task) => runningSince(task.time) ?? -Infinity))
  const settle = (track: TimeTrack) => {
    const since = runningSince(track)
    return since !== null && since < latestStart ? pauseTrack(track, latestStart) : track
  }
  stopwatch = settle(stopwatch)
  const runningTasks = tasks.filter((task) => runningSince(task.time) === latestStart)
  const settledTasks = tasks.map((task) => task === runningTasks[0] ? task : { ...task, time: runningTasks.includes(task) ? pauseTrack(task.time, latestStart) : settle(task.time) })
  if (isRunning(stopwatch) && runningTasks.length > 0) stopwatch = pauseTrack(stopwatch, latestStart)
  const settledTrash = trash.map((entry) => isRunning(entry.task.time) ? { ...entry, task: { ...entry.task, time: pauseTrack(entry.task.time, new Date(entry.deletedAt).getTime()) } } : entry)

  const defaults = createDefaultPreferences()
  const preferences = isRecord(value.preferences) ? value.preferences : {}
  return {
    version: 1,
    lists,
    tags,
    tasks: settledTasks,
    trash: settledTrash,
    stopwatch,
    sanctuary: normalizeSanctuary(value.sanctuary),
    preferences: {
      theme: oneOf(themes, preferences.theme, defaults.theme),
      sortMode: oneOf(sortModes, preferences.sortMode, defaults.sortMode),
      sidebarCollapsed: typeof preferences.sidebarCollapsed === 'boolean' ? preferences.sidebarCollapsed : defaults.sidebarCollapsed,
      launchAtLogin: typeof preferences.launchAtLogin === 'boolean' ? preferences.launchAtLogin : defaults.launchAtLogin,
      sanctuary: typeof preferences.sanctuary === 'boolean' ? preferences.sanctuary : defaults.sanctuary,
    },
  }
}

// Data saved before tags existed gets the default tags. After that the user's tags are kept as
// they are, except that there is always exactly one break tag.
function normalizeTags(value: unknown): Tag[] {
  if (!Array.isArray(value)) return createDefaultTags()
  const ids = new Set<string>()
  let hasBreak = false
  const tags = value.flatMap((candidate, index): Tag[] => {
    if (!isRecord(candidate) || typeof candidate.id !== 'string' || !candidate.id.trim() || ids.has(candidate.id)) return []
    ids.add(candidate.id)
    const isBreak = candidate.isBreak === true && !hasBreak
    if (isBreak) hasBreak = true
    return [{
      id: candidate.id,
      name: cleanText(candidate.name) || 'Untitled tag',
      color: cleanText(candidate.color) || palette[index % palette.length],
      isBreak,
      sortOrder: finiteNumber(candidate.sortOrder, index),
    }]
  })
  if (!hasBreak) tags.push(createBreakTag(tags.length))
  return tags
}

function normalizeTask(candidate: Record<string, unknown>, listId: string | null, index: number, now: string, tagIds: Set<string>): Task {
  const completed = Boolean(candidate.completed)
  const focusDates = normalizeFocusDates(candidate.focusDates)
  return {
    id: candidate.id as string,
    listId,
    title: cleanText(candidate.title) || 'Untitled task',
    page: normalizePage(candidate.page, candidate.notes, candidate.subtasks),
    isPage: candidate.isPage === true,
    dueAt: nullableIso(candidate.dueAt),
    focusDates,
    focusStatus: normalizeFocusStatus(candidate.focusStatus, focusDates),
    focusOrder: normalizeFocusOrder(candidate.focusOrder),
    starredOrder: typeof candidate.starredOrder === 'number' && Number.isFinite(candidate.starredOrder) ? candidate.starredOrder : null,
    stopwatchOrder: typeof candidate.stopwatchOrder === 'number' && Number.isFinite(candidate.stopwatchOrder) ? candidate.stopwatchOrder : null,
    reminderAt: nullableIso(candidate.reminderAt),
    recurrence: oneOf(recurrences, candidate.recurrence, 'none'),
    starred: Boolean(candidate.starred),
    completed,
    completedAt: completed ? nullableIso(candidate.completedAt) : null,
    createdAt: validIso(candidate.createdAt) || now,
    sortOrder: finiteNumber(candidate.sortOrder, index),
    tagIds: Array.isArray(candidate.tagIds) ? [...new Set(candidate.tagIds.filter((id): id is string => typeof id === 'string' && tagIds.has(id)))] : [],
    time: normalizeTrack(candidate.time, candidate.timeSpentMinutes, legacyTimeDay(focusDates, candidate, now)),
  }
}

const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function normalizeFocusDates(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const keys = value.filter((item): item is string => typeof item === 'string' && DAY_KEY_PATTERN.test(item))
  return [...new Set(keys)].sort()
}

function normalizeFocusStatus(value: unknown, focusDates: string[]): Record<string, FocusStatus> {
  if (!isRecord(value)) return {}
  const result: Record<string, FocusStatus> = {}
  for (const day of focusDates) {
    const status = value[day]
    if (status === 'done' || status === 'missed') result[day] = status
  }
  return result
}

// Day positions are kept for any valid day, not only planned ones: a task due today can be
// arranged on the Today page without being planned onto today in the calendar.
function normalizeFocusOrder(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {}
  const result: Record<string, number> = {}
  for (const [day, order] of Object.entries(value)) {
    if (DAY_KEY_PATTERN.test(day) && typeof order === 'number' && Number.isFinite(order)) result[day] = order
  }
  return result
}

// The day time saved as plain minutes most likely belongs to: the task's latest planned day up to
// today, else the day it was finished or created. Never a future day.
function legacyTimeDay(focusDates: string[], candidate: Record<string, unknown>, now: string) {
  const today = dayKeyOf(new Date(now))
  const planned = focusDates.filter((day) => day <= today).sort().pop()
  if (planned) return planned
  const stamp = nullableIso(candidate.completedAt) || nullableIso(candidate.createdAt)
  const day = stamp ? dayKeyOf(new Date(stamp)) : today
  return day <= today ? day : today
}

// Sessions need a valid start and a valid or open end; only the latest may be open. Data saved
// before stopwatches existed carried whole minutes, which go on `legacyDay`.
function normalizeTrack(value: unknown, legacyMinutes: unknown, legacyDay: string): TimeTrack {
  const track = emptyTrack()
  if (!isRecord(value)) {
    if (typeof legacyMinutes === 'number' && Number.isFinite(legacyMinutes) && legacyMinutes > 0) {
      track.adjustments[legacyDay] = Math.round(legacyMinutes) * 60
    }
    return track
  }
  const sessions: TimeSession[] = []
  for (const item of Array.isArray(value.sessions) ? value.sessions : []) {
    if (!isRecord(item)) continue
    const start = validIso(item.start)
    if (!start) continue
    const end = item.end === null ? null : validIso(item.end)
    if (item.end !== null && !end) continue
    if (end && new Date(end).getTime() < new Date(start).getTime()) continue
    sessions.push({ start, end })
  }
  sessions.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())
  track.sessions = sessions.filter((session, index) => session.end !== null || index === sessions.length - 1)
  if (isRecord(value.adjustments)) {
    for (const [day, seconds] of Object.entries(value.adjustments)) {
      if (DAY_KEY_PATTERN.test(day) && typeof seconds === 'number' && Number.isFinite(seconds) && seconds !== 0) track.adjustments[day] = seconds
    }
  }
  return track
}

// A page is lines of text and subtasks. Data saved before pages existed had plain notes and a
// separate subtask list; the notes become the page's first lines and the subtasks follow them.
// A line never holds a line break: one that does is split into lines (a subtask's is joined up).
function normalizePage(value: unknown, legacyNotes: unknown, legacySubtasks: unknown): PageLine[] {
  const ids = new Set<string>()
  const freshId = (candidate: unknown) => {
    const id = typeof candidate === 'string' && candidate.trim() && !ids.has(candidate) ? candidate : uid('line')
    ids.add(id)
    return id
  }
  const textLines = (text: string, id?: unknown): PageLine[] => text.split(/\r\n|\r|\n/).map((part, index) => ({ id: freshId(index === 0 ? id : undefined), kind: 'text', text: part }))
  const oneLine = (text: string) => text.replace(/\s*(?:\r\n|\r|\n)\s*/g, ' ')

  if (Array.isArray(value)) {
    return value.flatMap((candidate): PageLine[] => {
      if (!isRecord(candidate) || typeof candidate.text !== 'string') return []
      if (candidate.kind === 'subtask') return [{ id: freshId(candidate.id), kind: 'subtask', text: oneLine(candidate.text), completed: Boolean(candidate.completed), date: typeof candidate.date === 'string' && DAY_KEY_PATTERN.test(candidate.date) ? candidate.date : null }]
      if (candidate.kind === 'text') return textLines(candidate.text, candidate.id)
      return []
    })
  }

  const page: PageLine[] = typeof legacyNotes === 'string' && legacyNotes.trim() ? textLines(legacyNotes.replace(/\s+$/, '')) : []
  for (const candidate of Array.isArray(legacySubtasks) ? legacySubtasks : []) {
    if (!isRecord(candidate)) continue
    page.push({ id: freshId(candidate.id), kind: 'subtask', text: oneLine(cleanText(candidate.title)) || 'Untitled subtask', completed: Boolean(candidate.completed), date: null })
  }
  return page
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function cleanText(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function validIso(value: unknown) {
  if (typeof value !== 'string' || !Number.isFinite(new Date(value).getTime())) return null
  return value
}

function nullableIso(value: unknown) {
  return value === null ? null : validIso(value)
}

function finiteNumber(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return options.includes(value as T) ? value as T : fallback
}

export function nextOccurrence(iso: string | null, recurrence: Recurrence) {
  if (!iso || recurrence === 'none') return null
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return null
  if (recurrence === 'daily') date.setDate(date.getDate() + 1)
  if (recurrence === 'weekdays') {
    do date.setDate(date.getDate() + 1)
    while (date.getDay() === 0 || date.getDay() === 6)
  }
  if (recurrence === 'weekly') date.setDate(date.getDate() + 7)
  if (recurrence === 'monthly') {
    const dayOfMonth = date.getDate()
    date.setDate(1)
    date.setMonth(date.getMonth() + 1)
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
    date.setDate(Math.min(dayOfMonth, lastDay))
  }
  if (recurrence === 'yearly') {
    const month = date.getMonth()
    const dayOfMonth = date.getDate()
    date.setDate(1)
    date.setFullYear(date.getFullYear() + 1)
    date.setMonth(month)
    const lastDay = new Date(date.getFullYear(), month + 1, 0).getDate()
    date.setDate(Math.min(dayOfMonth, lastDay))
  }
  return date.toISOString()
}
