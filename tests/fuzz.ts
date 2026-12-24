import { describe, expect, it } from 'vitest'
import { createSeedData, createTask, uid } from '../src/data'
import { subtaskLine, textLine } from '../src/page'
import { Replica, type Change } from '../src/sync/replica'
import { isRunning, pauseTrack, startTrack } from '../src/time'
import type { KnotData } from '../src/types'
import { essence, patch } from './helpers'

// Three devices making random changes, hearing from each other late, twice and out of order.
export function fuzz(from: number, to: number) { describe('any order of changes', () => {
  const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
  const days = ['2027-01-01', '2027-01-02', '2027-01-03']

  const mutate = (data: KnotData, random: () => number, clock: number): KnotData => {
    const any = <T>(items: T[]): T | undefined => items[Math.floor(random() * items.length)]
    const task = any(data.tasks)
    const list = any(data.lists)
    const day = any(days)!
    if (!task) return { ...data, tasks: [...data.tasks, { ...createTask(null, 'Again', 0), focusDates: [day] }] }
    switch (Math.floor(random() * 17)) {
      case 0: return { ...data, tasks: [...data.tasks, { ...createTask(list?.id ?? null, `Task ${random()}`, 0), focusDates: [day] }] }
      case 1: return patch(data, task.id, { title: `Title ${random()}` })
      case 2: return patch(data, task.id, { completed: !task.completed, completedAt: task.completed ? null : new Date(clock).toISOString() })
      case 3: return { ...data, tasks: data.tasks.filter((item) => item !== task), trash: [{ task: { ...task, time: pauseTrack(task.time, clock) }, listName: 'Somewhere', deletedAt: new Date(clock).toISOString() }, ...data.trash] }
      case 4: { const entry = any(data.trash); return entry && (entry.task.listId === null || data.lists.some((item) => item.id === entry.task.listId)) ? { ...data, trash: data.trash.filter((item) => item !== entry), tasks: [...data.tasks, entry.task] } : data }
      case 5: { const entry = any(data.trash); return { ...data, trash: data.trash.filter((item) => item !== entry) } }
      case 6: return patch(data, task.id, { focusDates: task.focusDates.includes(day) && (task.listId || task.focusDates.length > 1) ? task.focusDates.filter((item) => item !== day) : [...new Set([...task.focusDates, day])].sort(), focusStatus: {} })
      case 7: return patch(data, task.id, { focusDates: [...new Set([...task.focusDates, day])].sort(), focusStatus: { ...task.focusStatus, [day]: 'done' } })
      case 8: { const page = [...task.page]; page.splice(Math.floor(random() * (page.length + 1)), 0, random() < 0.5 ? textLine(`Line ${random()}`) : subtaskLine(`Sub ${random()}`)); return patch(data, task.id, { page }) }
      case 9: { const page = [...task.page]; const [line] = page.splice(Math.floor(random() * page.length), 1); if (line) page.splice(Math.floor(random() * (page.length + 1)), 0, line); return patch(data, task.id, { page }) }
      case 10: { const line = any(task.page); return patch(data, task.id, { page: task.page.filter((item) => item !== line) }) }
      case 11: { const line = any(task.page); return patch(data, task.id, { page: task.page.map((item) => item !== line ? item : item.kind === 'text' ? { ...item, kind: 'subtask', completed: random() < 0.5, date: null } : { id: item.id, kind: 'text', text: `Was ${random()}` }) }) }
      case 12: { const paused = { ...data, stopwatch: pauseTrack(data.stopwatch, clock), tasks: data.tasks.map((item) => isRunning(item.time) ? { ...item, time: pauseTrack(item.time, clock) } : item) }; return patch(paused, task.id, (item) => ({ time: startTrack(item.time, clock) })) }
      case 13: return patch(data, task.id, { time: pauseTrack(task.time, clock) })
      case 14: return { ...data, lists: [...data.lists, { id: uid('list'), name: 'New', color: '#fff', createdAt: new Date(clock).toISOString(), sortOrder: data.lists.length }] }
      case 15: return list && data.lists.length > 1 ? { ...data, lists: data.lists.filter((item) => item !== list), tasks: data.tasks.filter((item) => item.listId !== list.id) } : data
      default: { const tag = any(data.tags); return tag ? patch(data, task.id, { tagIds: task.tagIds.includes(tag.id) ? task.tagIds.filter((id) => id !== tag.id) : [...task.tagIds, tag.id] }) : data }
    }
  }

  it.each(Array.from({ length: to - from }, (_, index) => from + index))('ends the same everywhere (%i)', (seed) => {
    const random = seeded(seed * 7919 + 1)
    let clock = Date.parse('2027-01-01T12:00:00Z')
    const skew = [0, -400_000, 90_000]
    const shuffled = <T>(items: T[]) => items.map((item) => ({ item, key: random() })).sort((a, b) => a.key - b.key).map(({ item }) => item)
    const devices = skew.map((offset, index) => new Replica(`device${index}`, () => clock + offset))
    devices[0].observe(createSeedData(), true)
    const log: { from: number; changes: Change[] }[] = []
    const heard = devices.map(() => new Set<number>())
    const send = (index: number) => {
      const changes = devices[index].pending()
      if (changes.length === 0) return
      log.push({ from: index, changes })
      devices[index].sent(changes)
    }
    // Half the runs hear old news again; the other half hear each thing once.
    const hear = (index: number, entry: number) => { if (seed % 2 && (heard[index].has(entry) || log[entry].from === index)) return; devices[index].merge(log[entry].changes); heard[index].add(entry) }
    send(0); hear(1, 0); hear(2, 0)

    for (let step = 0; step < 120; step += 1) {
      clock += Math.floor(random() * 5000)
      const index = Math.floor(random() * devices.length)
      const device = devices[index]
      const roll = random()
      if (roll < 0.6) device.observe(mutate(device.data, random, clock))
      else if (roll < 0.8) send(index)
      else if (roll < 0.97) hear(index, Math.floor(random() * log.length))
      else devices[index] = Replica.load(JSON.parse(JSON.stringify(device.save())), () => clock + skew[index])
    }
    for (let round = 0; round < 6; round += 1) {
      devices.forEach((_, index) => send(index))
      devices.forEach((_, index) => shuffled(log.map((_entry, entry) => entry)).forEach((entry) => hear(index, entry)))
    }
    expect(devices.every((device) => !device.hasPending)).toBe(true) // and the mending comes to rest
    expect(essence(devices[1].data)).toEqual(essence(devices[0].data))
    expect(essence(devices[2].data)).toEqual(essence(devices[0].data))
    // Not only what shows: the records underneath are the same too.
    const record = (device: Replica) => device.everything().map((change) => JSON.stringify(change)).sort()
    expect(record(devices[1])).toEqual(record(devices[0]))
    expect(record(devices[2])).toEqual(record(devices[0]))
    for (const device of devices) {
      expect(device.data.tasks.filter((task) => isRunning(task.time)).length).toBeLessThanOrEqual(1)
      const ids = [...device.data.tasks, ...device.data.trash.map((entry) => entry.task)].map((task) => task.id)
      expect(new Set(ids).size).toBe(ids.length)
      // A fresh device given everything sees the same.
      const fresh = new Replica('fresh')
      fresh.merge(device.everything())
      expect(essence(fresh.data)).toEqual(essence(device.data))
    }
  })
}) }
