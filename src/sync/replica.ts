import { createDefaultPreferences } from '../data'
import { dayKeyOf } from '../format'
import { pauseTrack, runningSince } from '../time'
import { Clock, originStamp } from './clock'
import { STOPWATCH, buildList, buildTag, buildTask, buildTrack, emptyData, isKnown, isThere, listFields, listKey, tagFields, tagKey, taskFields, taskKey, trackFields, type Fields, type Value } from './fields'
import type { DeletedTask, KnotData, Task } from '../types'

// One device's record of every piece of the data and when it last changed. The app keeps working on
// its own plain KnotData; `observe` finds what the user changed by comparing, and `merge` takes in
// what other devices changed. The later change to a piece wins on every device, so all of them end
// up with the same data whatever order the changes arrive in.

export type Change = [entity: string, field: string, value: Value, stamp: string]

interface Piece { value: Value; stamp: string }

export interface SavedReplica {
  version: 1
  device: string
  stamps: string[]
  entities: Record<string, [field: string, value: Value, stamp: number][]>
  unsent: [entity: string, field: string][]
}

const separator = '\n'
// The cut a piece falls under besides the entity's own: `cut/<line>` for a line and all its parts.
const lineCut = (field: string) => { const line = /^line\/([^/]+)/.exec(field)?.[1]; return line === undefined ? null : `cut/${line}` }
const kinds = 'lgst' // lists, tags and the stopwatch travel ahead of the tasks that need them

export class Replica {
  readonly clock: Clock
  private readonly entities = new Map<string, Map<string, Piece>>()
  private readonly unsent = new Set<string>()
  private view: KnotData // the data as this record last described it

  constructor(readonly device: string, now?: () => number) {
    this.clock = new Clock(device, now)
    this.view = emptyData(createDefaultPreferences())
  }

  static load(saved: SavedReplica, now?: () => number): Replica {
    const replica = new Replica(saved.device, now)
    for (const stamp of saved.stamps) replica.clock.seen(stamp)
    for (const [entity, pieces] of Object.entries(saved.entities)) {
      replica.entities.set(entity, new Map(pieces.map(([field, value, stamp]) => [field, { value, stamp: saved.stamps[stamp] }])))
    }
    for (const [entity, field] of saved.unsent) replica.unsent.add(entity + separator + field)
    replica.rebuild(new Map([...replica.entities.keys()].map((entity) => [entity, new Set<string>()])))
    return replica
  }

  save(): SavedReplica {
    const stamps: string[] = []
    const indexOf = new Map<string, number>()
    const entities: SavedReplica['entities'] = {}
    for (const [entity, pieces] of this.entities) {
      entities[entity] = [...pieces].map(([field, { value, stamp }]) => {
        let index = indexOf.get(stamp)
        if (index === undefined) { index = stamps.push(stamp) - 1; indexOf.set(stamp, index) }
        return [field, value, index]
      })
    }
    return { version: 1, device: this.device, stamps, entities, unsent: [...this.unsent].map((key) => key.split(separator) as [string, string]) }
  }

  get isEmpty() { return this.entities.size === 0 }
  get data() { return this.view }

  // ----- Changes made here

  // Records whatever differs from the last data seen. `fromBefore` is for the data a device had
  // before it began syncing, which gives way to anything already changed elsewhere.
  observe(next: KnotData, fromBefore = false): boolean {
    const previous = this.view
    if (next === previous) return false
    const before = this.unsent.size
    let stamp: string | null = null
    let changed = false
    const write = (entity: string, now: Fields | null) => {
      stamp ??= fromBefore ? originStamp(this.device) : this.clock.tick()
      const old = this.fieldsOf(entity)
      const put = (field: string, value: Value) => {
        changed = true
        this.put(entity, field, { value, stamp: stamp! })
        this.unsent.add(entity + separator + field)
      }
      const cutAt = (cut: string) => old[cut] ?? null
      if (now === null) return put('cut', stamp)
      // Lines that were on the page and aren't any more.
      for (const [field, value] of Object.entries(old)) {
        const cut = lineCut(field)
        if (cut && field.lastIndexOf('/') === 4 && !(field in now) && isThere(value, cutAt(cut))) put(cut, stamp)
      }
      for (const [field, value] of Object.entries(now)) {
        // Something here again after it was deleted says which deletion it comes after.
        const cut = field === 'born' ? 'cut' : field.startsWith('line/') && field.lastIndexOf('/') === 4 ? lineCut(field) : null
        if (cut) { if (!isThere(old[field] ?? null, cutAt(cut))) put(field, cutAt(cut) ?? true) } else if ((old[field] ?? null) !== value) put(field, value)
      }
      for (const [field, value] of Object.entries(old)) {
        if (value !== null && !(field in now) && isKnown(field) && !field.startsWith('line/')) put(field, null)
        // A line that turned from a subtask into text loses its tick and day.
        else if (value !== null && !(field in now) && field.startsWith('line/') && field.lastIndexOf('/') > 4 && field.slice(0, field.lastIndexOf('/')) in now) put(field, null)
      }
    }
    const compare = <T extends { id: string }>(was: T[], now: T[], key: (id: string) => string, fields: (item: T) => Fields) => {
      if (was === now) return
      const old = new Map(was.map((item) => [item.id, item]))
      for (const item of now) {
        const other = old.get(item.id)
        old.delete(item.id)
        if (other !== item) write(key(item.id), fields(item))
      }
      for (const id of old.keys()) write(key(id), null)
    }

    compare(previous.lists, next.lists, listKey, listFields)
    compare(previous.tags, next.tags, tagKey, tagFields)
    if (previous.stopwatch !== next.stopwatch) write(STOPWATCH, trackFields(next.stopwatch))

    if (previous.tasks !== next.tasks || previous.trash !== next.trash) {
      type Held = { task: Task; entry: DeletedTask | null }
      const held = (data: KnotData) => {
        const all = new Map<string, Held>()
        for (const entry of data.trash) all.set(entry.task.id, { task: entry.task, entry })
        for (const task of data.tasks) all.set(task.id, { task, entry: null })
        return all
      }
      const was = held(previous)
      for (const [id, now] of held(next)) {
        const old = was.get(id)
        was.delete(id)
        if (old && old.task === now.task && old.entry === now.entry) continue
        const entity = taskKey(id)
        const known = (field: string) => this.entities.get(entity)?.get(field)?.value ?? null
        write(entity, taskFields(now.task, now.entry, known))
      }
      for (const id of was.keys()) write(taskKey(id), null)
    }

    this.view = next
    return changed || this.unsent.size !== before
  }

  // What other devices haven't been sent yet.
  pending(): Change[] {
    const changes: Change[] = []
    for (const key of this.unsent) {
      const [entity, field] = key.split(separator)
      const piece = this.entities.get(entity)?.get(field)
      if (piece) changes.push([entity, field, piece.value, piece.stamp])
      else this.unsent.delete(key)
    }
    return inOrder(changes)
  }

  get hasPending() { return this.unsent.size > 0 }

  // Those changes arrived. A piece changed again in the meantime still has to go.
  sent(changes: Change[]) {
    for (const [entity, field, , stamp] of changes) {
      const piece = this.entities.get(entity)?.get(field)
      if (!piece || piece.stamp === stamp) this.unsent.delete(entity + separator + field)
    }
  }

  // Everything, for a device starting from nothing.
  everything(): Change[] {
    const changes: Change[] = []
    for (const [entity, pieces] of this.entities) for (const [field, piece] of pieces) changes.push([entity, field, piece.value, piece.stamp])
    return inOrder(changes)
  }

  // The server lost what it had: all of it has to be sent again.
  resendEverything() {
    for (const [entity, pieces] of this.entities) for (const field of pieces.keys()) this.unsent.add(entity + separator + field)
  }

  // ----- Changes made elsewhere

  // Takes in changes from other devices. Whatever the user has changed here must have been observed
  // first. Returns the new data, or null when nothing in it is different.
  merge(changes: Change[]): KnotData | null {
    const touched = new Map<string, Set<string>>()
    for (const [entity, field, value, stamp] of changes) {
      this.clock.seen(stamp)
      const pieces = this.entities.get(entity)
      const existing = pieces?.get(field)
      if (existing && existing.stamp >= stamp) continue
      // Something deleted stays deleted: news about it from before then comes too late.
      const cuts = [field === 'cut' ? null : 'cut', lineCut(field)].map((cut) => cut && pieces?.get(cut)?.value)
      if (cuts.some((cut) => typeof cut === 'string' && stamp < cut)) continue
      this.put(entity, field, { value, stamp })
      this.unsent.delete(entity + separator + field)
      if ((existing?.value ?? null) === value) continue
      const fields = touched.get(entity)
      if (fields) fields.add(field)
      else touched.set(entity, new Set([field]))
    }
    if (touched.size === 0) return null
    this.rebuild(touched)
    const merged = this.view
    this.observe(repair(merged))
    return this.view
  }

  // ----- Inside

  private fieldsOf(entity: string): Fields {
    return Object.fromEntries([...this.entities.get(entity) ?? []].map(([field, piece]) => [field, piece.value]))
  }

  private put(entity: string, field: string, piece: Piece) {
    let pieces = this.entities.get(entity)
    if (!pieces) this.entities.set(entity, pieces = new Map())
    pieces.set(field, piece)
    if (typeof piece.value !== 'string' || (field !== 'cut' && !field.startsWith('cut/'))) return
    // Once a thing is deleted only the cut is kept.
    for (const [other, { stamp }] of pieces) {
      if (other === field || stamp >= piece.value || (field !== 'cut' && lineCut(other) !== field)) continue
      pieces.delete(other)
      this.unsent.delete(entity + separator + other)
    }
  }

  // Brings the data up to date with the record for the entities touched. Everything else, and every
  // page not touched, stays the very same object, so nothing on screen is disturbed.
  private rebuild(touched: Map<string, Set<string>>) {
    const pieces = (entity: string) => this.entities.get(entity) ?? new Map<string, Piece>()
    const read = (entity: string) => (field: string) => pieces(entity).get(field)?.value
    const status = (entity: string) => isThere(read(entity)('born') ?? null, read(entity)('cut') ?? null) ? read(entity)('') ?? null : null

    const update = <T extends { id: string }>(items: T[], kind: string, key: (id: string) => string, build: (id: string) => T): T[] => {
      const ids = new Set([...touched.keys()].filter((entity) => entity.startsWith(`${kind}/`)).map((entity) => entity.slice(2)))
      if (ids.size === 0) return items
      const next = items.flatMap((item) => {
        if (!ids.delete(item.id)) return [item]
        return status(key(item.id)) === 'live' ? [build(item.id)] : []
      })
      return [...next, ...[...ids].filter((id) => status(key(id)) === 'live').map(build)]
    }

    const old = new Map([...this.view.trash.map((entry) => entry.task), ...this.view.tasks].map((task) => [task.id, task]))
    const task = (id: string): Task => {
      const entity = taskKey(id)
      const built = buildTask(id, new Map([...pieces(entity)].map(([field, piece]) => [field, piece.value])))
      const before = old.get(id)
      const changed = [...touched.get(entity) ?? []]
      if (before && !changed.some((field) => field.startsWith('line/') || field.startsWith('cut/'))) built.page = before.page
      if (before && !changed.some((field) => field.startsWith('run/') || field.startsWith('adjust/'))) built.time = before.time
      return built
    }

    const known = new Set(this.view.tasks.map((item) => item.id))
    let tasks = update(this.view.tasks, 't', taskKey, task)
    if (tasks !== this.view.tasks) {
      const arrived = tasks.filter((item) => !known.has(item.id)).sort((a, b) => a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1)
      tasks = [...tasks.filter((item) => known.has(item.id)), ...arrived]
    }

    let trash = this.view.trash
    const touchedTasks = [...touched.keys()].filter((entity) => entity.startsWith('t/'))
    if (touchedTasks.length > 0) {
      const ids = new Set(touchedTasks.map((entity) => entity.slice(2)))
      const rebuilt = [...ids].filter((id) => status(taskKey(id)) === 'trash').map((id): DeletedTask => {
        const from = read(taskKey(id))
        return { task: task(id), listName: String(from('trashedFrom') ?? 'Untitled list'), deletedAt: String(from('trashedAt') ?? new Date(0).toISOString()) }
      })
      if (rebuilt.length > 0 || trash.some((entry) => ids.has(entry.task.id))) {
        trash = [...trash.filter((entry) => !ids.has(entry.task.id)), ...rebuilt].sort((a, b) => a.deletedAt > b.deletedAt ? -1 : a.deletedAt < b.deletedAt ? 1 : 0)
      }
    }

    this.view = {
      ...this.view,
      lists: update(this.view.lists, 'l', listKey, (id) => buildList(id, read(listKey(id)))),
      tags: update(this.view.tags, 'g', tagKey, (id) => buildTag(id, read(tagKey(id)))),
      tasks,
      trash,
      stopwatch: touched.has(STOPWATCH) ? buildTrack([...pieces(STOPWATCH)].map(([field, piece]) => [field, piece.value])) : this.view.stopwatch,
    }
  }
}

function inOrder(changes: Change[]) {
  return changes.sort((a, b) => kinds.indexOf(a[0][0]) - kinds.indexOf(b[0][0]))
}

// Two changes that are each fine can add up to something the app never makes itself: a task in a list
// the other device deleted, or two stopwatches running. Every device mends these the same way.
export function repair(data: KnotData): KnotData {
  let next = data

  if (next.tags.filter((tag) => tag.isBreak).length > 1) {
    const keep = next.tags.filter((tag) => tag.isBreak).map((tag) => tag.id).sort()[0]
    next = { ...next, tags: next.tags.map((tag) => tag.isBreak && tag.id !== keep ? { ...tag, isBreak: false } : tag) }
  }

  const listIds = new Set(next.lists.map((list) => list.id))
  if (next.tasks.some((task) => task.listId !== null && !listIds.has(task.listId))) {
    let home = [...next.lists].sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : 1))[0]
    if (!home) {
      home = { id: 'list-recovered', name: 'Recovered tasks', color: '#64748b', createdAt: new Date(0).toISOString(), sortOrder: 0 }
      next = { ...next, lists: [home] }
    }
    next = { ...next, tasks: next.tasks.map((task) => task.listId !== null && !listIds.has(task.listId) ? { ...task, listId: home.id } : task) }
  }

  // A calendar-only task whose last days were each taken off on a different device.
  const dayless = next.tasks.filter((task) => task.listId === null && task.focusDates.length === 0)
  if (dayless.length > 0) {
    const entries = dayless.map((task): DeletedTask => ({
      task: { ...task, focusDates: [dayKeyOf(new Date(task.createdAt))], time: pauseTrack(task.time) },
      listName: 'Calendar only',
      deletedAt: new Date().toISOString(),
    }))
    next = { ...next, tasks: next.tasks.filter((task) => !dayless.includes(task)), trash: [...entries, ...next.trash] }
  }

  // The stopwatch started last keeps running; any other stopped when it started.
  const running = [
    ...next.tasks.flatMap((task) => { const since = runningSince(task.time); return since === null ? [] : [{ id: task.id as string | null, since }] }),
    ...(runningSince(next.stopwatch) === null ? [] : [{ id: null, since: runningSince(next.stopwatch)! }]),
  ].sort((a, b) => b.since - a.since || ((a.id ?? '') < (b.id ?? '') ? -1 : 1))
  if (running.length > 1) {
    const [last, ...others] = running
    const stop = new Set(others.map((item) => item.id))
    next = {
      ...next,
      stopwatch: stop.has(null) ? pauseTrack(next.stopwatch, last.since) : next.stopwatch,
      tasks: next.tasks.map((task) => stop.has(task.id) ? { ...task, time: pauseTrack(task.time, last.since) } : task),
    }
  }
  // Nothing in Recently deleted runs.
  if (next.trash.some((entry) => runningSince(entry.task.time) !== null)) {
    next = { ...next, trash: next.trash.map((entry) => runningSince(entry.task.time) === null ? entry : { ...entry, task: { ...entry.task, time: pauseTrack(entry.task.time, Date.parse(entry.deletedAt)) } }) }
  }
  return next
}
