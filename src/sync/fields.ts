import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing'
import type { DeletedTask, KnotData, PageLine, Recurrence, Tag, Task, TaskList, TimeSession, TimeTrack } from '../types'

// The data, taken apart into the smallest pieces that can change on their own, so two devices can
// change different parts of the same task and both changes stay. A piece is a named value on an
// entity: a task (t/<id>), a list (l/<id>), a tag (g/<id>) or the open stopwatch (s). Things a task
// holds many of (its days, tags, stopwatch runs, page lines) get a piece each.
//
// The piece named '' says where the entity is: 'live', or 'trash' (tasks only). A missing piece reads
// as null.
//
// Deleting something for good leaves a cut: the moment it was deleted. Everything about it from
// before the cut is dropped, on every device, however late it arrives. Being there at all is also a
// piece, `born`, which says which cut it came after (true when there was none), so changes from a
// device that hadn't heard of the deletion can't bring half of it back. Lines on a page work the same
// way: `line/<id>` is the line's birth and `cut/<id>` its cut.

export type Value = string | number | boolean | null
export type Fields = Record<string, Value>

const RUNNING = 'running'

export const isThere = (born: Value, cut: Value) => born !== null && (cut === null || (typeof born === 'string' && born >= (cut as string)))

const TASK_FIELDS = ['listId', 'title', 'isPage', 'dueAt', 'starredOrder', 'stopwatchOrder', 'reminderAt', 'recurrence', 'starred', 'completed', 'completedAt', 'createdAt', 'sortOrder'] as const
const LIST_FIELDS = ['name', 'color', 'createdAt', 'sortOrder'] as const
const TAG_FIELDS = ['name', 'color', 'isBreak', 'sortOrder'] as const

// Ids are Knot's own (no slashes), but data can be imported, so ids inside a name are escaped.
const within = encodeURIComponent

export const STOPWATCH = 's'
export const taskKey = (id: string) => `t/${id}`
export const listKey = (id: string) => `l/${id}`
export const tagKey = (id: string) => `g/${id}`

// The pieces this version of Knot writes, and so may clear. Any other piece came from a newer version
// and is left alone.
const FAMILIES = ['day/', 'mark/', 'slot/', 'tag/', 'run/', 'adjust/', 'line/']
const NAMES = new Set<string>([...TASK_FIELDS, ...LIST_FIELDS, ...TAG_FIELDS, 'trashedFrom', 'trashedAt'])
export const isKnown = (field: string) => NAMES.has(field) || FAMILIES.some((family) => field.startsWith(family))

export function listFields(list: TaskList): Fields {
  const fields: Fields = { '': 'live', born: true }
  for (const name of LIST_FIELDS) fields[name] = list[name]
  return fields
}

export function tagFields(tag: Tag): Fields {
  const fields: Fields = { '': 'live', born: true }
  for (const name of TAG_FIELDS) fields[name] = tag[name]
  return fields
}

export function trackFields(track: TimeTrack, fields: Fields = {}): Fields {
  for (const session of track.sessions) fields[`run/${session.start}`] = session.end ?? RUNNING
  for (const [day, seconds] of Object.entries(track.adjustments)) fields[`adjust/${day}`] = seconds
  return fields
}

// `known` is what is already on record for the task: where its lines stand, which the page itself
// doesn't say.
export function taskFields(task: Task, trash: DeletedTask | null, known: (field: string) => Value): Fields {
  const fields: Fields = { '': trash ? 'trash' : 'live', born: true }
  if (trash) { fields.trashedFrom = trash.listName; fields.trashedAt = trash.deletedAt }
  for (const name of TASK_FIELDS) fields[name] = task[name]
  for (const day of task.focusDates) fields[`day/${day}`] = true
  for (const [day, status] of Object.entries(task.focusStatus)) fields[`mark/${day}`] = status
  for (const [day, order] of Object.entries(task.focusOrder)) fields[`slot/${day}`] = order
  for (const id of task.tagIds) fields[`tag/${within(id)}`] = true
  trackFields(task.time, fields)
  const places = placeLines(task.page.map((line) => line.id), (id) => {
    const place = isThere(known(`line/${within(id)}`), known(`cut/${within(id)}`)) ? known(`line/${within(id)}/place`) : null
    return typeof place === 'string' ? place : null
  })
  for (const line of task.page) {
    const at = `line/${within(line.id)}`
    fields[at] = true
    fields[`${at}/place`] = places.get(line.id)!
    fields[`${at}/kind`] = line.kind
    fields[`${at}/text`] = line.text
    if (line.kind === 'subtask') { fields[`${at}/done`] = line.completed; fields[`${at}/date`] = line.date }
  }
  return fields
}

// Gives every line a place that sorts in page order, keeping the places lines already have wherever
// the order allows, so moving one line changes that line only.
export function placeLines(ids: string[], placeOf: (id: string) => string | null): Map<string, string> {
  const places = ids.map(placeOf)
  // The longest run of lines whose places already ascend stays put.
  const best: number[] = []
  const previous: number[] = []
  places.forEach((place, index) => {
    if (place === null) return
    let low = 0
    let high = best.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (places[best[middle]]! < place) low = middle + 1
      else high = middle
    }
    previous[index] = low > 0 ? best[low - 1] : -1
    best[low] = index
  })
  const kept = new Set<number>()
  for (let index = best.length > 0 ? best[best.length - 1] : -1; index >= 0; index = previous[index]) kept.add(index)

  const result = new Map<string, string>()
  let before: string | null = null
  for (let index = 0; index < ids.length;) {
    if (kept.has(index)) {
      before = places[index]!
      result.set(ids[index], before)
      index += 1
      continue
    }
    let end = index
    while (end < ids.length && !kept.has(end)) end += 1
    const after = end < ids.length ? places[end]! : null
    const fresh: string[] = end - index === 1 ? [generateKeyBetween(before, after)] : generateNKeysBetween(before, after, end - index)
    fresh.forEach((place, offset) => result.set(ids[index + offset], place))
    before = fresh[fresh.length - 1]
    index = end
  }
  return result
}

// ----- Putting it back together. Pieces come from Knot's own devices, but maybe from a newer
// version of it, so anything unexpected is passed over rather than trusted.

type Read = (field: string) => Value | undefined
const text = (value: Value | undefined, otherwise = '') => typeof value === 'string' ? value : otherwise
const textOrNull = (value: Value | undefined) => typeof value === 'string' ? value : null
const number = (value: Value | undefined, otherwise = 0) => typeof value === 'number' && Number.isFinite(value) ? value : otherwise
const numberOrNull = (value: Value | undefined) => typeof value === 'number' && Number.isFinite(value) ? value : null
const EPOCH = new Date(0).toISOString()

export function buildList(id: string, read: Read): TaskList {
  return { id, name: text(read('name'), 'Untitled list'), color: text(read('color'), '#64748b'), createdAt: text(read('createdAt'), EPOCH), sortOrder: number(read('sortOrder')) }
}

export function buildTag(id: string, read: Read): Tag {
  return { id, name: text(read('name'), 'Untitled tag'), color: text(read('color'), '#64748b'), isBreak: read('isBreak') === true, sortOrder: number(read('sortOrder')) }
}

export function buildTrack(fields: Iterable<[string, Value]>): TimeTrack {
  const sessions: TimeSession[] = []
  const adjustments: Record<string, number> = {}
  for (const [name, value] of fields) {
    if (value === null) continue
    if (name.startsWith('run/') && typeof value === 'string') sessions.push({ start: name.slice(4), end: value === RUNNING ? null : value })
    else if (name.startsWith('adjust/') && typeof value === 'number' && value !== 0) adjustments[name.slice(7)] = value
  }
  sessions.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || (a.start < b.start ? -1 : 1))
  // Only the last run may still be going; one with another after it ended when that one began.
  return {
    sessions: sessions.map((session, index) => session.end === null && index < sessions.length - 1 ? { ...session, end: sessions[index + 1].start } : session),
    adjustments: Object.fromEntries(Object.entries(adjustments).sort(([a], [b]) => a < b ? -1 : 1)),
  }
}

export function buildTask(id: string, fields: Map<string, Value>): Task {
  const read: Read = (field) => fields.get(field)
  const focusDates: string[] = []
  const focusStatus: Task['focusStatus'] = {}
  const focusOrder: Task['focusOrder'] = {}
  const tagIds: string[] = []
  const lines: { place: string; line: PageLine }[] = []
  for (const [name, value] of fields) {
    if (value === null) continue
    if (name.startsWith('day/')) focusDates.push(name.slice(4))
    else if (name.startsWith('slot/') && typeof value === 'number') focusOrder[name.slice(5)] = value
    else if (name.startsWith('tag/')) tagIds.push(decodeURIComponent(name.slice(4)))
    else if (name.startsWith('line/') && !name.includes('/', 5) && isThere(value, fields.get(`cut/${name.slice(5)}`) ?? null)) {
      const lineId = decodeURIComponent(name.slice(5))
      const base = { id: lineId, text: text(read(`${name}/text`)) }
      lines.push({
        place: text(read(`${name}/place`)),
        line: read(`${name}/kind`) === 'subtask'
          ? { ...base, kind: 'subtask', completed: read(`${name}/done`) === true, date: textOrNull(read(`${name}/date`)) }
          : { ...base, kind: 'text' },
      })
    }
  }
  focusDates.sort()
  for (const day of focusDates) {
    const mark = read(`mark/${day}`)
    if (mark === 'done' || mark === 'missed') focusStatus[day] = mark
  }
  lines.sort((a, b) => a.place < b.place ? -1 : a.place > b.place ? 1 : a.line.id < b.line.id ? -1 : 1)
  const completed = read('completed') === true
  return {
    id,
    listId: textOrNull(read('listId')),
    title: text(read('title')),
    page: lines.map((item) => item.line),
    isPage: read('isPage') === true,
    dueAt: textOrNull(read('dueAt')),
    focusDates,
    focusStatus,
    focusOrder,
    starredOrder: numberOrNull(read('starredOrder')),
    stopwatchOrder: numberOrNull(read('stopwatchOrder')),
    reminderAt: textOrNull(read('reminderAt')),
    recurrence: text(read('recurrence'), 'none') as Recurrence,
    starred: read('starred') === true,
    completed,
    completedAt: completed ? textOrNull(read('completedAt')) : null,
    createdAt: text(read('createdAt'), EPOCH),
    sortOrder: number(read('sortOrder')),
    tagIds,
    time: buildTrack(fields),
  }
}

export function emptyData(preferences: KnotData['preferences']): KnotData {
  return { version: 1, lists: [], tags: [], tasks: [], trash: [], stopwatch: { sessions: [], adjustments: {} }, preferences }
}
