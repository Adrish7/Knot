import { nextOccurrence, palette, sortFocusDay, uid } from './data'
import { dateKey, dayKeyOf, parseDateKey, todayKey } from './format'
import { copyPage, samePage, subtasksOf } from './page'
import { emptyTrack, isRunning, pauseTrack, startTrack, totalSeconds } from './time'
import type { DeletedTask, FocusStatus, KnotData, Task, TaskList, TimeTrack } from './types'

// What can be done to the data, as plain functions from one state to the next. The window (App.tsx)
// and Claude (assistant.ts) both go through these, so a change means the same whoever makes it.

export function newTaskSortOrder(tasks: Task[], listId: string) {
  return tasks.reduce((order, task) => (
    task.listId === listId && !task.completed
      ? Math.min(order, task.sortOrder - 1)
      : order
  ), 0)
}

// Every route into the trash goes through here, so a running stopwatch is always stopped.
export function makeTrashEntry(task: Task, lists: TaskList[]): DeletedTask {
  return { task: { ...task, time: pauseTrack(task.time) }, listName: task.listId === null ? 'Calendar only' : lists.find((list) => list.id === task.listId)?.name ?? 'Untitled list', deletedAt: new Date().toISOString() }
}

// The next position at the end of a list.
export function endSortOrder(tasks: Task[], listId: string | null) {
  return tasks.reduce((order, task) => task.listId === listId ? Math.max(order, task.sortOrder + 1) : order, 0)
}

// Puts a task on `day` (adding it, or moving it there from `fromDay`) at the position in that
// day's list given by `beforeTaskId` — null appends, undefined keeps the task's current slot.
// Every task planned on that day then gets an explicit position so the order sticks.
export function placeFocus(current: KnotData, taskId: string, day: string, fromDay: string | null, beforeTaskId: string | null | undefined): KnotData {
  const moving = current.tasks.find((task) => task.id === taskId)
  if (!moving) return current
  let placed = moving
  if (fromDay && fromDay !== day) {
    const { [fromDay]: status, ...focusStatus } = moving.focusStatus
    const { [fromDay]: _order, ...focusOrder } = moving.focusOrder
    placed = {
      ...moving,
      focusDates: [...new Set([...moving.focusDates.filter((item) => item !== fromDay), day])].sort(),
      focusStatus: status ? { ...focusStatus, [day]: status } : focusStatus,
      focusOrder,
    }
  } else if (!moving.focusDates.includes(day)) {
    placed = { ...moving, focusDates: [...moving.focusDates, day].sort() }
  }
  const ordered = sortFocusDay(current.tasks.filter((task) => task.focusDates.includes(day)), day)
  const currentIndex = ordered.findIndex((task) => task.id === taskId)
  const peers = ordered.filter((task) => task.id !== taskId)
  const rawIndex = beforeTaskId === undefined ? currentIndex : beforeTaskId === null ? peers.length : peers.findIndex((task) => task.id === beforeTaskId)
  peers.splice(rawIndex < 0 ? peers.length : rawIndex, 0, placed)
  const orderOf = new Map(peers.map((task, position) => [task.id, position]))
  return {
    ...current,
    tasks: current.tasks.map((task) => {
      const next = task.id === taskId ? placed : task
      const position = orderOf.get(next.id)
      return position === undefined ? next : { ...next, focusOrder: { ...next.focusOrder, [day]: position } }
    }),
  }
}

// Calendar days from one date to a later one, whatever the clocks did in between.
function daysBetween(from: Date, to: Date) {
  return Math.round((parseDateKey(dateKey(to)).getTime() - parseDateKey(dateKey(from)).getTime()) / 86_400_000)
}

// The next occurrence of a repeating task that has just been completed, or null when it doesn't
// repeat. Tasks with a due date repeat by due date (and reminder, kept the same distance before it);
// tasks without one repeat by their latest planned day, else their latest subtask's, or today. Occurrences already in the past
// are skipped, so finishing an overdue task schedules the next one ahead. `at` is when it was
// completed, so reopening later still finds the copy that completing made.
// `shiftDays` is how far ahead the copy is, so the days of its subtasks move along with it.
function nextRepeat(source: Task, at = Date.now()): Pick<Task, 'dueAt' | 'reminderAt' | 'focusDates'> & { shiftDays: number } | null {
  if (source.recurrence === 'none') return null
  if (source.dueAt) {
    let dueAt = nextOccurrence(source.dueAt, source.recurrence)
    while (dueAt && new Date(dueAt).getTime() <= at) dueAt = nextOccurrence(dueAt, source.recurrence)
    if (!dueAt) return null
    const reminderAt = source.reminderAt ? new Date(new Date(source.reminderAt).getTime() + new Date(dueAt).getTime() - new Date(source.dueAt).getTime()).toISOString() : null
    // A calendar-only task lives on its planned days, so the next one is planned for its due day.
    return { dueAt, reminderAt, focusDates: source.listId === null ? [dateKey(new Date(dueAt))] : [], shiftDays: daysBetween(new Date(source.dueAt), new Date(dueAt)) }
  }
  const atDay = dayKeyOf(new Date(at))
  const latest = (days: string[]) => [...days].sort().pop()
  const anchor = parseDateKey(latest(source.focusDates) ?? latest(subtasksOf(source).flatMap((subtask) => subtask.date ?? [])) ?? atDay)
  anchor.setHours(12)
  let next = nextOccurrence(anchor.toISOString(), source.recurrence)
  while (next && dateKey(new Date(next)) <= atDay) next = nextOccurrence(next, source.recurrence)
  return next ? { dueAt: null, reminderAt: null, focusDates: [dateKey(new Date(next))], shiftDays: daysBetween(anchor, new Date(next)) } : null
}

// A calendar-only task exists only on its planned days, so losing the last one sends it to
// Recently deleted, as it was before the change, so restoring brings its days back.
function trashIfDayless(current: KnotData, original: Task, next: Task): KnotData | null {
  if (next.listId !== null || next.focusDates.length > 0) return null
  return { ...current, tasks: current.tasks.filter((task) => task.id !== original.id), trash: [makeTrashEntry(original, current.lists), ...current.trash] }
}

export function patchTask(current: KnotData, taskId: string, patch: Partial<Task>): KnotData {
  const task = current.tasks.find((item) => item.id === taskId)
  if (!task) return current
  const next = { ...task, ...patch }
  const trashed = trashIfDayless(current, task, next)
  if (trashed) return trashed
  if (patch.focusDates && !patch.focusStatus) {
    next.focusStatus = Object.fromEntries(Object.entries(next.focusStatus).filter(([day]) => next.focusDates.includes(day)))
  }
  if (patch.starred === false) next.starredOrder = null
  return { ...current, tasks: current.tasks.map((item) => item.id === taskId ? next : item) }
}

export function removeFocusDay(current: KnotData, taskId: string, day: string): KnotData {
  const task = current.tasks.find((item) => item.id === taskId)
  if (!task) return current
  const focusDates = task.focusDates.filter((item) => item !== day)
  const trashed = trashIfDayless(current, task, { ...task, focusDates })
  if (trashed) return trashed
  const { [day]: _removedStatus, ...focusStatus } = task.focusStatus
  const { [day]: _removedOrder, ...focusOrder } = task.focusOrder
  return { ...current, tasks: current.tasks.map((item) => item.id === taskId ? { ...task, focusDates, focusStatus, focusOrder } : item) }
}

export function markFocusDay(current: KnotData, taskId: string, day: string, status: FocusStatus | null): KnotData {
  return {
    ...current,
    tasks: current.tasks.map((task) => {
      if (task.id !== taskId) return task
      const { [day]: _removed, ...focusStatus } = task.focusStatus
      return { ...task, focusStatus: status ? { ...focusStatus, [day]: status } : focusStatus }
    }),
  }
}

// Done for today, the same as ticking the task's chip on today in the calendar. A task not planned
// for today gets today as a focus day so the mark has a day to live on.
export function markDoneToday(current: KnotData, taskId: string, done: boolean): KnotData {
  const today = todayKey()
  return {
    ...current,
    tasks: current.tasks.map((item) => {
      if (item.id !== taskId) return item
      const { [today]: _removed, ...focusStatus } = item.focusStatus
      if (!done) return { ...item, focusStatus }
      const focusDates = item.focusDates.includes(today) ? item.focusDates : [...item.focusDates, today].sort()
      return { ...item, focusDates, focusStatus: { ...focusStatus, [today]: 'done' }, time: pauseTrack(item.time) }
    }),
  }
}

// Completes or reopens a task. Completing a repeating one makes its next copy; reopening takes that
// copy back.
export function setCompleted(current: KnotData, taskId: string, completed: boolean): KnotData {
  const source = current.tasks.find((task) => task.id === taskId)
  if (!source) return current
  let tasks = current.tasks.map((task) => task.id === taskId ? { ...task, completed, completedAt: completed ? new Date().toISOString() : null, time: completed ? pauseTrack(task.time) : task.time } : task)
  const repeat = nextRepeat(source, !completed && source.completedAt ? new Date(source.completedAt).getTime() : Date.now())
  const isNextCopy = (task: Task) => repeat !== null && task.id !== source.id && !task.completed && task.listId === source.listId && task.title === source.title && task.recurrence === source.recurrence && task.dueAt === repeat.dueAt && (repeat.dueAt !== null || task.focusDates.join() === repeat.focusDates.join())
  if (completed && !source.completed && repeat && !tasks.some(isNextCopy)) {
    tasks.push({ ...source, dueAt: repeat.dueAt, reminderAt: repeat.reminderAt, focusDates: repeat.focusDates, id: uid('task'), focusStatus: {}, focusOrder: {}, starredOrder: null, stopwatchOrder: null, completed: false, completedAt: null, createdAt: new Date().toISOString(), sortOrder: endSortOrder(tasks, source.listId), page: copyPage(source.page, true, repeat.shiftDays), time: emptyTrack() })
  }
  // Reopening takes back the copy completing made, as long as nothing has been done with it.
  if (!completed && source.completed && repeat) {
    const untouched = (task: Task) => isNextCopy(task) && totalSeconds(task.time) === 0 && samePage(task.page, copyPage(source.page, true, repeat.shiftDays)) && task.createdAt >= (source.completedAt ?? '')
    tasks = tasks.filter((task) => !untouched(task))
  }
  return { ...current, tasks }
}

export function trashTask(current: KnotData, taskId: string): KnotData {
  const task = current.tasks.find((item) => item.id === taskId)
  if (!task) return current
  return {
    ...current,
    tasks: current.tasks.filter((item) => item.id !== taskId),
    trash: [makeTrashEntry(task, current.lists), ...current.trash],
  }
}

export function restoreFromTrash(current: KnotData, taskId: string): KnotData {
  const entry = current.trash.find((item) => item.task.id === taskId)
  if (!entry) return current
  const lists = [...current.lists]
  const listId = entry.task.listId
  if (listId !== null && !lists.some((list) => list.id === listId)) {
    // Revived under its old id, so restoring the list's other tasks puts them back in it too.
    const revived: TaskList = { id: listId, name: entry.listName, color: palette[lists.length % palette.length], createdAt: new Date().toISOString(), sortOrder: lists.length }
    lists.push(revived)
  }
  const restored: Task = { ...entry.task, listId, sortOrder: endSortOrder(current.tasks, listId) }
  return {
    ...current,
    lists,
    tasks: [...current.tasks, restored],
    trash: current.trash.filter((item) => item.task.id !== taskId),
  }
}

// Moves a task into `targetListId` ahead of `beforeTaskId` (or to the end), then renumbers
// the open/completed peers of both lists so every position is explicit.
export function moveTaskTo(current: KnotData, taskId: string, targetListId: string, beforeTaskId?: string): KnotData {
  const moving = current.tasks.find((task) => task.id === taskId)
  if (!moving) return current
  const peersOf = (listId: string | null) => current.tasks
    .filter((task) => task.listId === listId && task.completed === moving.completed && task.id !== taskId)
    .sort((a, b) => a.sortOrder - b.sortOrder)
  const targetPeers = peersOf(targetListId)
  const rawIndex = beforeTaskId ? targetPeers.findIndex((task) => task.id === beforeTaskId) : targetPeers.length
  targetPeers.splice(rawIndex < 0 ? targetPeers.length : rawIndex, 0, moving)
  const sourcePeers = moving.listId === targetListId ? [] : peersOf(moving.listId)

  const orderOf = new Map<string, number>()
  targetPeers.forEach((task, position) => orderOf.set(task.id, position))
  sourcePeers.forEach((task, position) => orderOf.set(task.id, position))
  return {
    ...current,
    tasks: current.tasks.map((task) => {
      const position = orderOf.get(task.id)
      if (position === undefined) return task
      return task.id === taskId ? { ...task, listId: targetListId, sortOrder: position } : { ...task, sortOrder: position }
    }),
  }
}

// The list goes; its tasks go to Recently deleted.
export function removeListFrom(current: KnotData, listId: string): KnotData {
  return {
    ...current,
    lists: current.lists.filter((item) => item.id !== listId),
    tasks: current.tasks.filter((task) => task.listId !== listId),
    trash: [...current.tasks.filter((task) => task.listId === listId).map((task) => makeTrashEntry(task, current.lists)), ...current.trash],
  }
}

export function removeTagFrom(current: KnotData, tagId: string): KnotData {
  const strip = (task: Task) => task.tagIds.includes(tagId) ? { ...task, tagIds: task.tagIds.filter((id) => id !== tagId) } : task
  return {
    ...current,
    tags: current.tags.filter((item) => item.id !== tagId),
    tasks: current.tasks.map(strip),
    trash: current.trash.map((entry) => ({ ...entry, task: strip(entry.task) })),
  }
}

// ----- Stopwatches. A target is a task id, or null for the open stopwatch. Only one runs at a time.

export function trackOf(current: KnotData, target: string | null) {
  return target === null ? current.stopwatch : current.tasks.find((task) => task.id === target)?.time ?? null
}

export function withTrack(current: KnotData, target: string | null, change: (track: TimeTrack) => TimeTrack): KnotData {
  if (target === null) return { ...current, stopwatch: change(current.stopwatch) }
  return { ...current, tasks: current.tasks.map((task) => task.id === target ? { ...task, time: change(task.time) } : task) }
}

export function pauseEverything(current: KnotData, now: number): KnotData {
  return {
    ...current,
    stopwatch: pauseTrack(current.stopwatch, now),
    tasks: current.tasks.map((task) => isRunning(task.time) ? { ...task, time: pauseTrack(task.time, now) } : task),
  }
}

// Already running: the session is left alone rather than closed and reopened.
export function startOn(current: KnotData, target: string | null, now: number): KnotData {
  const track = trackOf(current, target)
  if (!track || isRunning(track)) return current
  return withTrack(pauseEverything(current, now), target, (running) => startTrack(running, now))
}
