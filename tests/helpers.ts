import type { KnotData, Task } from '../src/types'

export const patch = (data: KnotData, id: string, change: Partial<Task> | ((task: Task) => Partial<Task>)): KnotData => ({ ...data, tasks: data.tasks.map((task) => task.id === id ? { ...task, ...(typeof change === 'function' ? change(task) : change) } : task) })

// What matters about the data: everything but the order of the arrays, which carries no meaning
// between devices, and the preferences, which stay on each device.
export const essence = (data: KnotData) => {
  const byId = <T extends { id: string }>(items: T[]) => Object.fromEntries([...items].sort((a, b) => a.id < b.id ? -1 : 1).map((item) => [item.id, item]))
  const task = (item: Task) => ({ ...item, tagIds: [...item.tagIds].sort() })
  return { lists: byId(data.lists), tags: byId(data.tags), tasks: byId(data.tasks.map(task)), trash: byId(data.trash.map((entry) => ({ id: entry.task.id, ...entry, task: task(entry.task) }))), stopwatch: data.stopwatch }
}
