import type { ColorName, NewLine, TaskFields, ToolInput, ToolName } from '../mcp/tools'
import { markDoneToday, markFocusDay, moveTaskTo, newTaskSortOrder, patchTask, pauseEverything, removeListFrom, removeTagFrom, restoreFromTrash, setCompleted, startOn, trashTask, withTrack } from './actions'
import { createTask, palette, sortFocusDay, sortStarred, uid } from './data'
import { dateKey, dayKeyOf, isForToday, isOverdue, todayKey } from './format'
import { pageText, subtaskLine, subtasksOf, textLine } from './page'
import { isRunning, runningSince, setTotalSeconds, totalSeconds } from './time'
import type { KnotData, PageLine, Tag, Task, TaskList } from './types'

// What Claude can do in Knot, through the connector (mcp/tools.ts lists the tools and what they take).
// Every tool goes from one state to the next like anything done in the window, and either does all
// it was asked or throws and changes nothing. Its answer is what Claude reads; `message` is what the
// person sees in the window.

export interface Outcome {
  data: KnotData // the same object when nothing changed
  result: unknown
  message?: string
  stopwatch?: string | null // what the Stopwatch page should show now
}

const colorNames: ColorName[] = ['red', 'orange', 'yellow', 'green', 'teal', 'cyan', 'blue', 'indigo', 'purple', 'pink', 'brown', 'gray'] // in palette order
const colorOf = (name: ColorName) => palette[colorNames.indexOf(name)]
const nameOfColor = (hex: string) => colorNames[palette.indexOf(hex.toLowerCase())] ?? hex

const DEFAULT_DUE_HOUR = 8 // as in the date picker

const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? '' : 's'}`
const quoted = (items: { title: string }[], noun = 'task') => items.length === 1 ? `“${items[0].title}”` : count(items.length, noun)
const unique = <T,>(items: T[]) => [...new Set(items)]

// ----- Reading what Claude sends

function toIso(value: string | null) {
  if (value === null) return null
  const [day, time] = value.split('T')
  const [year, month, date] = day.split('-').map(Number)
  const [hours, minutes] = time ? time.split(':').map(Number) : [DEFAULT_DUE_HOUR, 0]
  return new Date(year, month - 1, date, hours, minutes).toISOString()
}

// A list or tag by id, else by name whatever its case.
function findNamed<T extends { id: string; name: string }>(items: T[], ref: string, noun: string): T {
  const byId = items.find((item) => item.id === ref)
  if (byId) return byId
  const wanted = ref.trim().toLowerCase()
  const matches = items.filter((item) => item.name.trim().toLowerCase() === wanted)
  if (matches.length === 1) return matches[0]
  if (matches.length > 1) throw new Error(`There are ${matches.length} ${noun}s named “${ref}”. Use an id: ${matches.map((item) => item.id).join(', ')}.`)
  throw new Error(`There is no ${noun} “${ref}”. ${items.length > 0 ? `The ${noun}s are: ${items.map((item) => item.name).join(', ')}.` : `There are no ${noun}s yet.`}`)
}

const tagIdsOf = (data: KnotData, refs: string[]) => unique(refs.map((ref) => findNamed(data.tags, ref, 'tag').id))

function findTask(data: KnotData, id: string): Task {
  const task = data.tasks.find((item) => item.id === id)
  if (task) return task
  if (data.trash.some((entry) => entry.task.id === id)) throw new Error(`“${data.trash.find((entry) => entry.task.id === id)!.task.title}” (${id}) is in Recently deleted. Restore it first.`)
  throw new Error(`There is no task with the id ${id}. Use find_tasks to get ids.`)
}

function patchOf(data: KnotData, fields: TaskFields): Partial<Task> {
  const patch: Partial<Task> = {}
  if (fields.due !== undefined) patch.dueAt = toIso(fields.due)
  if (fields.reminder !== undefined) patch.reminderAt = toIso(fields.reminder)
  if (fields.planned_days) patch.focusDates = unique(fields.planned_days).sort()
  if (fields.recurrence) patch.recurrence = fields.recurrence
  if (fields.starred !== undefined) patch.starred = fields.starred
  if (fields.tags) patch.tagIds = tagIdsOf(data, fields.tags)
  if (fields.is_page !== undefined) patch.isPage = fields.is_page
  return patch
}

const oneLine = (text: string) => text.replace(/\s*(?:\r\n|\r|\n)\s*/g, ' ').trim()

function toLines(line: NewLine): PageLine[] {
  if (line.kind === 'text') return line.text.split(/\r\n|\r|\n/).map((part) => textLine(part))
  return [{ ...subtaskLine(oneLine(line.text), line.completed ?? false), date: line.date ?? null }]
}

// ----- Writing what Claude reads. Empty fields are left out, so a long answer stays short.

function localTime(iso: string) {
  const date = new Date(iso)
  return `${dateKey(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

const minutesOn = (task: Task) => Math.round(totalSeconds(task.time) / 60)

function describeTask(data: KnotData, task: Task, listName?: string) {
  const subtasks = subtasksOf(task)
  return {
    id: task.id,
    title: task.title,
    list: listName ?? data.lists.find((list) => list.id === task.listId)?.name ?? null,
    calendar_only: task.listId === null || undefined,
    is_page: task.isPage || undefined,
    completed: task.completed && task.completedAt ? localTime(task.completedAt) : task.completed || undefined,
    due: task.dueAt ? localTime(task.dueAt) : undefined,
    overdue: isOverdue(task) || undefined,
    planned_days: task.focusDates.length > 0 ? task.focusDates : undefined,
    marked_days: Object.keys(task.focusStatus).length > 0 ? task.focusStatus : undefined,
    reminder: task.reminderAt ? localTime(task.reminderAt) : undefined,
    recurrence: task.recurrence === 'none' ? undefined : task.recurrence,
    starred: task.starred || undefined,
    tags: task.tagIds.length > 0 ? data.tags.filter((tag) => task.tagIds.includes(tag.id)).map((tag) => tag.name) : undefined,
    subtasks: subtasks.length > 0 ? `${subtasks.filter((subtask) => subtask.completed).length} of ${subtasks.length} done` : undefined,
    minutes_spent: minutesOn(task) || undefined,
    stopwatch_running: isRunning(task.time) || undefined,
  }
}

function describePage(task: Task) {
  return task.page.map((line) => line.kind === 'text'
    ? { line_id: line.id, kind: line.kind, text: line.text }
    : { line_id: line.id, kind: line.kind, text: line.text, completed: line.completed, date: line.date ?? undefined })
}

const describeTasks = (data: KnotData, ids: string[]) => ids.flatMap((id) => {
  const task = data.tasks.find((item) => item.id === id)
  return task ? [describeTask(data, task)] : []
})

const describeList = (data: KnotData, list: TaskList) => ({
  id: list.id,
  name: list.name,
  color: nameOfColor(list.color),
  open: data.tasks.filter((task) => task.listId === list.id && !task.completed).length,
  completed: data.tasks.filter((task) => task.listId === list.id && task.completed).length,
})

const describeTag = (tag: Tag) => ({ id: tag.id, name: tag.name, color: nameOfColor(tag.color), counts_as_break: tag.isBreak || undefined })

function describeStopwatch(data: KnotData) {
  const task = data.tasks.find((item) => isRunning(item.time))
  const since = task ? runningSince(task.time) : runningSince(data.stopwatch)
  if (since === null) return { running: false }
  return { running: true, since: localTime(new Date(since).toISOString()), task: task ? { id: task.id, title: task.title } : null }
}

// The days a task touches: its deadline, the days it is planned for and its subtasks' own.
function daysOf(task: Task) {
  return [...(task.dueAt ? [dayKeyOf(new Date(task.dueAt))] : []), ...task.focusDates, ...subtasksOf(task).flatMap((subtask) => subtask.date ?? [])]
}

const bySortOrder = <T extends { sortOrder: number }>(items: T[]) => [...items].sort((a, b) => a.sortOrder - b.sortOrder)

// ----- The tools

type Handlers = { [Name in ToolName]: (data: KnotData, input: ToolInput<Name>) => Outcome }

const handlers: Handlers = {
  get_overview: (data) => {
    const open = data.tasks.filter((task) => !task.completed)
    return {
      data,
      result: {
        today: todayKey(),
        now: localTime(new Date().toISOString()),
        lists: bySortOrder(data.lists).map((list) => describeList(data, list)),
        tags: bySortOrder(data.tags).map(describeTag),
        open_tasks: open.length,
        for_today: open.filter(isForToday).length,
        overdue: open.filter(isOverdue).length,
        recently_deleted: data.trash.length,
        stopwatch: describeStopwatch(data),
      },
    }
  },

  find_tasks: (data, input) => {
    const needle = input.query?.trim().toLowerCase()
    const tag = input.tag ? findNamed(data.tags, input.tag, 'tag') : null
    const deleted = input.view === 'deleted'
    // A deleted task's list may be gone too, so there the name it had counts as well.
    const list = input.list && !deleted ? findNamed(data.lists, input.list, 'list') : null
    const inRange = (days: string[]) => (!input.from && !input.to) || days.some((day) => (!input.from || day >= input.from) && (!input.to || day <= input.to))
    const matches = (task: Task) => (!tag || task.tagIds.includes(tag.id))
      && (!needle || `${task.title} ${pageText(task)} ${data.tags.filter((item) => task.tagIds.includes(item.id)).map((item) => item.name).join(' ')}`.toLowerCase().includes(needle))
    const answer = (found: unknown[]) => ({ data, result: { total: found.length, tasks: found.slice(0, input.limit), more: found.length > input.limit || undefined } })

    if (deleted) {
      const wanted = input.list?.trim().toLowerCase()
      return answer(data.trash
        .filter((entry) => matches(entry.task) && inRange([dayKeyOf(new Date(entry.deletedAt))]) && (!wanted || entry.task.listId === input.list || entry.listName.toLowerCase() === wanted))
        .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
        .map((entry) => ({ ...describeTask(data, entry.task, entry.listName), deleted: localTime(entry.deletedAt) })))
    }

    let tasks = data.tasks.filter((task) => matches(task) && (!list || task.listId === list.id) && task.completed === (input.view === 'completed'))
    if (input.view === 'completed') {
      tasks = tasks
        .filter((task) => inRange(task.completedAt ? [dayKeyOf(new Date(task.completedAt))] : []))
        .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
      return answer(tasks.map((task) => describeTask(data, task)))
    }
    tasks = tasks.filter((task) => inRange(daysOf(task)))
    if (input.view === 'today') tasks = sortFocusDay(tasks.filter(isForToday), todayKey())
    else if (input.view === 'starred') tasks = sortStarred(tasks.filter((task) => task.starred))
    else {
      if (input.view === 'overdue') tasks = tasks.filter(isOverdue)
      // List by list as the sidebar shows them, calendar-only tasks last.
      const place = new Map(bySortOrder(data.lists).map((item, index) => [item.id, index]))
      const placeOf = (task: Task) => task.listId === null ? place.size : place.get(task.listId) ?? place.size
      tasks = bySortOrder(tasks).sort((a, b) => placeOf(a) - placeOf(b))
    }
    return answer(tasks.map((task) => describeTask(data, task)))
  },

  get_tasks: (data, input) => ({
    data,
    result: { tasks: unique(input.task_ids).map((id) => { const task = findTask(data, id); return { ...describeTask(data, task), created: localTime(task.createdAt), page: describePage(task) } }) },
  }),

  add_tasks: (data, input) => {
    const added = input.tasks.map((item): Task => {
      const list = item.list === null ? null : findNamed(data.lists, item.list, 'list')
      const task: Task = { ...createTask(list?.id ?? null, item.title, 0), ...patchOf(data, item), page: (item.page ?? []).flatMap(toLines) }
      if (!list && task.focusDates.length === 0) throw new Error(`“${item.title}” needs a list, or planned_days to live on the calendar only.`)
      return task
    })
    // New tasks go to the top of their list, so the last one is placed first.
    let tasks = data.tasks
    for (const task of [...added].reverse()) tasks = [...tasks, task.listId === null ? task : { ...task, sortOrder: newTaskSortOrder(tasks, task.listId) }]
    const next = { ...data, tasks }
    return { data: next, result: { added: describeTasks(next, added.map((task) => task.id)) }, message: `Claude added ${quoted(added)}` }
  },

  update_tasks: (data, input) => {
    let next = data
    const changed: Task[] = []
    for (const change of input.changes) {
      const task = findTask(next, change.task_id)
      const list = change.list === undefined ? null : findNamed(next.lists, change.list, 'list')
      if (list && list.id !== task.listId) next = moveTaskTo(next, task.id, list.id)
      const patch = patchOf(next, change)
      if (change.title) patch.title = change.title
      if (patch.focusDates?.length === 0 && task.listId === null && !list) throw new Error(`“${task.title}” is on the calendar only, so it needs at least one planned day. Give it a list, or delete it.`)
      next = patchTask(next, task.id, patch)
      changed.push(task)
    }
    const ids = unique(changed.map((task) => task.id))
    return { data: next, result: { updated: describeTasks(next, ids) }, message: `Claude changed ${ids.length === 1 ? quoted([changed[0]]) : count(ids.length, 'task')}` }
  },

  edit_page: (data, input) => {
    const task = findTask(data, input.task_id)
    let page = task.page
    const extra = new Map<string, PageLine[]>() // lines a changed line's text broke into, kept with it
    const lineOf = (id: string) => {
      const line = page.find((item) => item.id === id)
      if (!line) throw new Error(`“${task.title}” has no line with the id ${id}. Read it again with get_tasks.`)
      return line
    }
    const removed = new Set((input.remove ?? []).map((id) => lineOf(id).id))
    // Where the added lines go is worked out before anything is removed, so they may follow a removed line.
    const after = input.add_after ?? 'end'
    const at = after === 'start' ? 0 : after === 'end' ? page.length : page.indexOf(lineOf(after)) + 1
    for (const change of input.change ?? []) {
      const line = lineOf(change.line_id)
      if (removed.has(line.id)) throw new Error(`The line ${line.id} is both changed and removed.`)
      const kind = change.kind ?? line.kind
      if (kind === 'text' && (change.completed !== undefined || change.date)) throw new Error(`The line ${line.id} is text, and only a subtask can be completed or have a date.`)
      const text = change.text ?? line.text
      const was = line.kind === 'subtask' ? line : null
      const replacement: PageLine[] = kind === 'text'
        ? text.split(/\r\n|\r|\n/).map((part, index) => index === 0 ? { id: line.id, kind, text: part } : textLine(part))
        : [{ id: line.id, kind, text: oneLine(text), completed: change.completed ?? was?.completed ?? false, date: change.date === undefined ? was?.date ?? null : change.date }]
      extra.set(line.id, replacement.slice(1))
      page = page.map((item) => item.id === line.id ? replacement[0] : item)
    }
    const added = (input.add ?? []).flatMap(toLines)
    const kept = (lines: PageLine[]) => lines.filter((line) => !removed.has(line.id)).flatMap((line) => [line, ...(extra.get(line.id) ?? [])])
    // A page that holds only an empty line is an empty page.
    const isBlank = page.every((line) => line.text.trim() === '') && added.length > 0
    page = isBlank ? added : [...kept(page.slice(0, at)), ...added, ...kept(page.slice(at))]
    const next = patchTask(data, task.id, { page })
    return { data: next, result: { id: task.id, title: task.title, page: describePage(findTask(next, task.id)) }, message: `Claude edited “${task.title}”` }
  },

  complete_tasks: (data, input) => {
    const known = new Set(data.tasks.map((task) => task.id))
    const tasks = unique(input.task_ids).map((id) => findTask(data, id))
    const next = tasks.filter((task) => task.completed !== input.completed).reduce((current, task) => setCompleted(current, task.id, input.completed), data)
    const repeats = next.tasks.filter((task) => !known.has(task.id)).map((task) => task.id)
    return {
      data: next,
      result: { [input.completed ? 'completed' : 'reopened']: describeTasks(next, tasks.map((task) => task.id)), next_repeats: repeats.length > 0 ? describeTasks(next, repeats) : undefined },
      message: `Claude ${input.completed ? 'completed' : 'reopened'} ${quoted(tasks)}`,
    }
  },

  delete_tasks: (data, input) => {
    const tasks = unique(input.task_ids).map((id) => findTask(data, id))
    return {
      data: tasks.reduce((current, task) => trashTask(current, task.id), data),
      result: { moved_to_recently_deleted: tasks.map((task) => ({ id: task.id, title: task.title })) },
      message: `Claude moved ${quoted(tasks)} to Recently deleted`,
    }
  },

  restore_tasks: (data, input) => {
    const entries = unique(input.task_ids).map((id) => {
      const entry = data.trash.find((item) => item.task.id === id)
      if (!entry) throw new Error(`There is no task with the id ${id} in Recently deleted.`)
      return entry.task
    })
    const next = entries.reduce((current, task) => restoreFromTrash(current, task.id), data)
    return { data: next, result: { restored: describeTasks(next, entries.map((task) => task.id)) }, message: `Claude restored ${quoted(entries)}` }
  },

  order_tasks: (data, input) => {
    const first = unique(input.task_ids).map((id) => findTask(data, id))
    if (first.some((task) => task.completed)) throw new Error('Only open tasks can be put in order.')
    if (first.some((task) => task.listId === null)) throw new Error('Calendar-only tasks have no place in a list, Today or Starred.')
    const today = todayKey()
    const members = input.where === 'list' ? (task: Task) => task.listId === first[0].listId : input.where === 'today' ? isForToday : (task: Task) => task.starred
    const outsider = first.find((task) => !members(task))
    if (outsider) throw new Error(input.where === 'list' ? `“${outsider.title}” is in a different list from “${first[0].title}”.` : `“${outsider.title}” is not on the ${input.where === 'today' ? 'Today' : 'Starred'} page.`)
    const inOrder = input.where === 'list' ? bySortOrder<Task> : input.where === 'today' ? (tasks: Task[]) => sortFocusDay(tasks, today) : sortStarred
    const ids = new Set(first.map((task) => task.id))
    const rest = inOrder(data.tasks.filter((task) => task.listId !== null && !task.completed && members(task) && !ids.has(task.id)))
    const position = new Map([...first, ...rest].map((task, index) => [task.id, index]))
    const place = (task: Task, index: number): Task => input.where === 'list' ? { ...task, sortOrder: index }
      : input.where === 'today' ? { ...task, focusOrder: { ...task.focusOrder, [today]: index } } : { ...task, starredOrder: index }
    const { sortMode } = data.preferences
    return {
      data: { ...data, tasks: data.tasks.map((task) => { const index = position.get(task.id); return index === undefined ? task : place(task, index) }) },
      result: {
        order: [...first, ...rest].map((task) => ({ id: task.id, title: task.title })),
        note: input.where === 'list' && sortMode !== 'manual' ? `Knot is sorting lists by ${sortMode === 'date' ? 'due date' : 'starred first'}, so this order shows only once the user switches the sort back to manual.` : undefined,
      },
      message: `Claude put ${count(position.size, 'task')} in order`,
    }
  },

  mark_day: (data, input) => {
    const task = findTask(data, input.task_id)
    const today = todayKey()
    const day = input.day ?? today
    let next = data
    if (day === today && input.status === 'done') next = markDoneToday(next, task.id, true)
    else {
      if (!task.focusDates.includes(day)) {
        if (input.status !== 'done') throw new Error(`“${task.title}” is not planned for ${day}. ${task.focusDates.length > 0 ? `Its days are ${task.focusDates.join(', ')}.` : 'It has no planned days.'}`)
        next = patchTask(next, task.id, { focusDates: [...task.focusDates, day].sort() })
      }
      next = markFocusDay(next, task.id, day, input.status === 'clear' ? null : input.status)
    }
    return { data: next, result: { task: describeTasks(next, [task.id])[0] }, message: input.status === 'clear' ? `Claude cleared a mark on “${task.title}”` : `Claude marked “${task.title}” ${input.status}` }
  },

  stopwatch: (data, input) => {
    const now = Date.now()
    if (input.action === 'pause') {
      if (!describeStopwatch(data).running) return { data, result: { stopwatch: describeStopwatch(data), note: 'Nothing was running.' } }
      const next = pauseEverything(data, now)
      return { data: next, result: { stopwatch: describeStopwatch(next) }, message: 'Claude paused the stopwatch' }
    }
    const task = input.task_id ? findTask(data, input.task_id) : null
    if (task?.completed) throw new Error(`“${task.title}” is completed. Reopen it before timing it.`)
    const next = startOn(data, task?.id ?? null, now)
    return { data: next, result: { stopwatch: describeStopwatch(next) }, stopwatch: task?.id ?? null, message: task ? `Claude started the stopwatch on “${task.title}”` : 'Claude started the stopwatch' }
  },

  log_time: (data, input) => {
    const task = findTask(data, input.task_id)
    const day = input.day ?? todayKey()
    if (day > todayKey()) throw new Error('Time can’t be logged on a future day.')
    const now = Date.now()
    const next = withTrack(data, task.id, (track) => setTotalSeconds(track, Math.max(0, totalSeconds(track, now) + input.minutes * 60), day, now))
    return { data: next, result: { id: task.id, title: task.title, minutes_spent: minutesOn(findTask(next, task.id)) }, message: `Claude logged time on “${task.title}”` }
  },

  create_list: (data, input) => {
    if (data.lists.some((list) => list.name.trim().toLowerCase() === input.name.toLowerCase())) throw new Error(`There is already a list “${input.name}”.`)
    const list: TaskList = {
      id: uid('list'),
      name: input.name,
      color: input.color ? colorOf(input.color) : unusedColor(data.lists),
      createdAt: new Date().toISOString(),
      sortOrder: nextSortOrder(data.lists),
    }
    const next = { ...data, lists: [...data.lists, list] }
    return { data: next, result: { created: describeList(next, list) }, message: `Claude created the list ${list.name}` }
  },

  update_list: (data, input) => {
    const list = findNamed(data.lists, input.list, 'list')
    const changed: TaskList = { ...list, name: input.name ?? list.name, color: input.color ? colorOf(input.color) : list.color }
    let lists = data.lists.map((item) => item.id === list.id ? changed : item)
    if (input.position !== undefined) {
      const ordered = bySortOrder(lists).filter((item) => item.id !== list.id)
      ordered.splice(input.position - 1, 0, changed)
      lists = lists.map((item) => ({ ...item, sortOrder: ordered.findIndex((other) => other.id === item.id) }))
    }
    const next = { ...data, lists }
    return { data: next, result: { lists: bySortOrder(lists).map((item) => describeList(next, item)) }, message: `Claude changed the list ${changed.name}` }
  },

  delete_list: (data, input) => {
    const list = findNamed(data.lists, input.list, 'list')
    const tasks = data.tasks.filter((task) => task.listId === list.id)
    return {
      data: removeListFrom(data, list.id),
      result: { deleted: list.name, moved_to_recently_deleted: tasks.map((task) => ({ id: task.id, title: task.title })) },
      message: `Claude deleted the list ${list.name}`,
    }
  },

  create_tag: (data, input) => {
    if (data.tags.some((tag) => tag.name.trim().toLowerCase() === input.name.toLowerCase())) throw new Error(`There is already a tag “${input.name}”.`)
    const tag: Tag = { id: uid('tag'), name: input.name, color: input.color ? colorOf(input.color) : unusedColor(data.tags), isBreak: false, sortOrder: nextSortOrder(data.tags) }
    return { data: { ...data, tags: [...data.tags, tag] }, result: { created: describeTag(tag) }, message: `Claude created the tag ${tag.name}` }
  },

  update_tag: (data, input) => {
    const tag = findNamed(data.tags, input.tag, 'tag')
    const changed: Tag = { ...tag, name: input.name ?? tag.name, color: input.color ? colorOf(input.color) : tag.color }
    return { data: { ...data, tags: data.tags.map((item) => item.id === tag.id ? changed : item) }, result: { updated: describeTag(changed) }, message: `Claude changed the tag ${changed.name}` }
  },

  delete_tag: (data, input) => {
    const tag = findNamed(data.tags, input.tag, 'tag')
    if (tag.isBreak) throw new Error(`“${tag.name}” is the break tag, which Knot needs. It can be renamed but not deleted.`)
    const used = data.tasks.filter((task) => task.tagIds.includes(tag.id)).length
    return { data: removeTagFrom(data, tag.id), result: { deleted: tag.name, taken_off: count(used, 'task') }, message: `Claude deleted the tag ${tag.name}` }
  },
}

const nextSortOrder = (items: { sortOrder: number }[]) => items.reduce((order, item) => Math.max(order, item.sortOrder + 1), 0)

function unusedColor(items: { color: string }[]) {
  const used = new Set(items.map((item) => item.color))
  return palette.find((color) => !used.has(color)) ?? palette[items.length % palette.length]
}

export function runTool(data: KnotData, tool: string, input: unknown): Outcome {
  // The connector has checked the input against mcp/tools.ts. One left running since before an
  // update can only know older tools.
  const handler = Object.hasOwn(handlers, tool) ? handlers[tool as ToolName] as (data: KnotData, input: unknown) => Outcome : undefined
  if (!handler) throw new Error(`This version of Knot has no “${tool}”. Ask the user to update Knot.`)
  return handler(data, input)
}
