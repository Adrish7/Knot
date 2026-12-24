import { describe, expect, it } from 'vitest'
import { createSeedData, createTask, normalizeData } from '../src/data'
import { textLine } from '../src/page'
import { placeLines } from '../src/sync/fields'
import { Replica } from '../src/sync/replica'
import { isRunning, startTrack } from '../src/time'
import type { KnotData } from '../src/types'
import { essence, patch } from './helpers'

function pair(start = createSeedData()) {
  const mac = new Replica('mac')
  mac.observe(start, true)
  const phone = new Replica('phone')
  phone.merge(mac.pending())
  mac.sent(mac.pending())
  const swap = () => {
    const [a, b] = [mac.pending(), phone.pending()]
    mac.merge(b); phone.merge(a)
    mac.sent(a); phone.sent(b)
  }
  const settle = () => { for (let round = 0; round < 4; round += 1) swap() }
  return { mac, phone, swap, settle, start }
}
const agree = (mac: Replica, phone: Replica) => expect(essence(phone.data)).toEqual(essence(mac.data))

describe('two devices', () => {
  it('gives a new device everything', () => {
    const { mac, phone, start } = pair()
    expect(essence(mac.data)).toEqual(essence(start))
    agree(mac, phone)
  })

  it('keeps both changes when different parts of a task change', () => {
    const { mac, phone, settle, start } = pair()
    const id = start.tasks[0].id
    phone.observe(patch(phone.data, id, { title: 'Renamed on the phone' }))
    mac.observe(patch(mac.data, id, { dueAt: '2027-01-02T10:00:00.000Z', focusDates: ['2027-01-02'] }))
    settle()
    agree(mac, phone)
    expect(mac.data.tasks.find((task) => task.id === id)).toMatchObject({ title: 'Renamed on the phone', dueAt: '2027-01-02T10:00:00.000Z', focusDates: ['2027-01-02'] })
  })

  it('lets the later edit win on the same part, whichever arrives first', () => {
    const { mac, phone, settle, start } = pair()
    const id = start.tasks[0].id
    mac.observe(patch(mac.data, id, { title: 'First' }))
    phone.clock.seen(mac.pending()[0][3])
    phone.observe(patch(phone.data, id, { title: 'Second' }))
    settle()
    agree(mac, phone)
    expect(mac.data.tasks.find((task) => task.id === id)?.title).toBe('Second')
  })

  it('does not bring back a task deleted for good', () => {
    const { mac, phone, settle, start } = pair()
    const id = start.tasks[0].id
    mac.observe({ ...mac.data, tasks: mac.data.tasks.filter((task) => task.id !== id) })
    phone.observe(patch(phone.data, id, { starred: false, title: 'Edited after' }))
    settle()
    agree(mac, phone)
    expect(phone.data.tasks.some((task) => task.id === id)).toBe(false)
  })

  it('moves a task to and from Recently deleted', () => {
    const { mac, phone, settle, start } = pair()
    const task = start.tasks[0]
    mac.observe({ ...mac.data, tasks: mac.data.tasks.filter((item) => item.id !== task.id), trash: [{ task, listName: 'This week', deletedAt: new Date().toISOString() }] })
    settle()
    expect(phone.data.trash).toHaveLength(1)
    phone.observe({ ...phone.data, tasks: [...phone.data.tasks, phone.data.trash[0].task], trash: [] })
    settle()
    agree(mac, phone)
    expect(mac.data.tasks.find((item) => item.id === task.id)).toEqual(task)
  })

  it('replaces a task that was deleted and then imported again, without old edits showing through', () => {
    const { mac, phone, settle, start } = pair()
    const task = start.tasks[3]
    mac.observe({ ...mac.data, tasks: mac.data.tasks.filter((item) => item.id !== task.id) })
    phone.clock.seen(mac.pending()[0][3])
    phone.observe(patch(phone.data, task.id, { reminderAt: '2027-05-05T10:00:00.000Z', starred: true }))
    settle()
    mac.observe({ ...mac.data, tasks: [...mac.data.tasks, task] })
    settle()
    agree(mac, phone)
    expect(phone.data.tasks.find((item) => item.id === task.id)).toEqual(task)
  })

  it('lets a deletion win over a restore that had not heard of it', () => {
    const start = createSeedData()
    const task = start.tasks[0]
    let now = 1_000
    const [a, b, c] = ['a', 'b', 'c'].map((name) => new Replica(name, () => now))
    const without = (data: KnotData) => ({ ...data, tasks: data.tasks.filter((item) => item.id !== task.id) })
    const back = (data: KnotData) => ({ ...data, tasks: [...data.tasks, task] })
    const send = (from: Replica, ...to: Replica[]) => { const changes = from.pending(); to.forEach((other) => other.merge(changes)); from.sent(changes); return changes }
    a.observe(start, true); send(a, b, c)
    a.observe(without(a.data)); send(a, b, c)
    now = 2_000; a.observe(back(a.data)); const first = send(a, c)
    now = 3_000; c.observe(without(c.data))
    now = 4_000; b.observe(back(b.data)); send(b, a, c)
    b.merge(first); send(c, a, b)
    for (const device of [a, b, c]) expect(device.data.tasks.some((item) => item.id === task.id)).toBe(false)
  })

  it('merges writing on different lines of a page, and leaves other tasks untouched', () => {
    const { mac, phone, settle, start } = pair()
    const task = start.tasks[0]
    const [note, first, second] = task.page
    mac.observe(patch(mac.data, task.id, { page: [note, textLine('Added on the Mac'), first, second] }))
    phone.observe(patch(phone.data, task.id, (item) => ({ page: item.page.map((line) => line.id === second.id ? { ...line, completed: true } as typeof line : line) })))
    const others = mac.data.tasks.filter((item) => item.id !== task.id)
    settle()
    agree(mac, phone)
    const page = mac.data.tasks.find((item) => item.id === task.id)!.page
    expect(page.map((line) => line.text)).toEqual([note.text, 'Added on the Mac', first.text, second.text])
    expect(page[3]).toMatchObject({ completed: true })
    for (const other of others) expect(mac.data.tasks).toContain(other) // the same objects
  })

  it('keeps the page object when only the title changes, so writing on it is not disturbed', () => {
    const { mac, phone, settle, start } = pair()
    const id = start.tasks[0].id
    const page = mac.data.tasks[0].page
    phone.observe(patch(phone.data, id, { title: 'New title' }))
    settle()
    expect(mac.data.tasks.find((task) => task.id === id)!.page).toBe(page)
  })

  it('leaves one stopwatch running when each device started one', () => {
    const { mac, phone, settle, start } = pair()
    const now = Date.now()
    mac.observe(patch(mac.data, start.tasks[0].id, (task) => ({ time: startTrack(task.time, now - 60_000) })))
    phone.observe(patch(phone.data, start.tasks[1].id, (task) => ({ time: startTrack(task.time, now - 30_000) })))
    settle()
    agree(mac, phone)
    expect(mac.data.tasks.filter((task) => isRunning(task.time)).map((task) => task.id)).toEqual([start.tasks[1].id])
    expect(mac.data.tasks.find((task) => task.id === start.tasks[0].id)!.time.sessions[0].end).toBe(new Date(now - 30_000).toISOString())
  })

  it('finds a home for a task added to a list the other device deleted', () => {
    const { mac, phone, settle, start } = pair()
    const listId = start.lists[1].id
    mac.observe({ ...mac.data, lists: mac.data.lists.filter((list) => list.id !== listId), tasks: mac.data.tasks.filter((task) => task.listId !== listId) })
    const added = createTask(listId, 'Buy milk', 0)
    phone.observe({ ...phone.data, tasks: [...phone.data.tasks, added] })
    settle()
    agree(mac, phone)
    expect(mac.data.tasks.find((task) => task.id === added.id)?.listId).toBe(start.lists[0].id)
  })

  it('does not let data from before syncing began overwrite newer changes', () => {
    const { phone, settle, start } = pair()
    phone.observe(patch(phone.data, start.tasks[0].id, { title: 'Newer' }))
    settle()
    // The Mac loses its sync record (its data came back from a backup) and joins again.
    const again = new Replica('mac2')
    again.observe(start, true)
    const everything = phone.everything()
    phone.merge(again.pending())
    again.merge(everything)
    agree(again, phone)
    expect(again.data.tasks.find((task) => task.id === start.tasks[0].id)?.title).toBe('Newer')
  })

  it('survives being saved and opened again', () => {
    const { mac, start } = pair()
    mac.observe(patch(mac.data, start.tasks[0].id, { title: 'Unsent' }))
    const again = Replica.load(JSON.parse(JSON.stringify(mac.save())))
    expect(essence(again.data)).toEqual(essence(mac.data))
    expect(again.pending()).toEqual(mac.pending())
    expect(again.observe(normalizeData(JSON.parse(JSON.stringify(mac.data)))!)).toBe(false)
  })
})

describe('placeLines', () => {
  it('moves one line without touching the rest', () => {
    const first = placeLines(['a', 'b', 'c', 'd', 'e'], () => null)
    const second = placeLines(['a', 'e', 'b', 'c', 'd'], (id) => first.get(id) ?? null)
    expect(['a', 'b', 'c', 'd'].map((id) => second.get(id))).toEqual(['a', 'b', 'c', 'd'].map((id) => first.get(id)))
    const order = [...second].sort(([, a], [, b]) => a < b ? -1 : 1).map(([id]) => id)
    expect(order).toEqual(['a', 'e', 'b', 'c', 'd'])
  })
})
