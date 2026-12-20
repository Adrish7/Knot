import { uid } from './data'
import { dateKey, parseDateKey, todayKey } from './format'
import type { PageLine, Subtask, Task, TextLine } from './types'

// A task's subtasks, in page order. A checkbox left without words is still on the page, waiting to
// be written, but it is not a subtask anywhere else yet.
export function subtasksOf(task: Pick<Task, 'page'>): Subtask[] {
  return task.page.filter((line): line is Subtask => line.kind === 'subtask' && line.text.trim() !== '')
}

export function completedSubtasks(task: Pick<Task, 'page'>) {
  return subtasksOf(task).filter((subtask) => subtask.completed).length
}

// How far along the tasks on a page are.
export function pageProgress(task: Pick<Task, 'page'>) {
  const total = subtasksOf(task).length
  const done = completedSubtasks(task)
  return { total, done, ratio: total === 0 ? 0 : done / total }
}

// Whether the page holds any writing besides its subtasks.
export function hasNotes(task: Pick<Task, 'page'>) {
  return task.page.some((line) => line.kind === 'text' && line.text.trim() !== '')
}

// The first line of writing on the page, for a reminder's body.
export function firstNote(task: Pick<Task, 'page'>) {
  return task.page.find((line): line is TextLine => line.kind === 'text' && line.text.trim() !== '')?.text.trim() ?? ''
}

// Everything on the page as one string, for search.
export function pageText(task: Pick<Task, 'page'>) {
  return task.page.map((line) => line.text).join('\n')
}

export function toggleSubtaskIn(page: PageLine[], subtaskId: string): PageLine[] {
  return page.map((line) => line.kind === 'subtask' && line.id === subtaskId ? { ...line, completed: !line.completed } : line)
}

export function setSubtaskDateIn(page: PageLine[], subtaskId: string, date: string | null): PageLine[] {
  return page.map((line) => line.kind === 'subtask' && line.id === subtaskId ? { ...line, date } : line)
}

// What a folded page still shows: its subtasks for today, and any left over from before.
export function currentSubtasks(task: Pick<Task, 'page'>) {
  const today = todayKey()
  return subtasksOf(task).filter((subtask) => subtask.date !== null && (subtask.date === today || (subtask.date < today && !subtask.completed)))
}

// The next subtask with a day still to come.
export function upcomingSubtask(task: Pick<Task, 'page'>): (Subtask & { date: string }) | undefined {
  const today = todayKey()
  return subtasksOf(task)
    .filter((subtask): subtask is Subtask & { date: string } => !subtask.completed && subtask.date !== null && subtask.date > today)
    .sort((a, b) => a.date.localeCompare(b.date))[0]
}

// Whether two pages read the same, whatever the ids of their lines.
export function samePage(a: PageLine[], b: PageLine[]) {
  return a.length === b.length && a.every((line, index) => {
    const other = b[index]
    if (line.kind !== other.kind || line.text !== other.text) return false
    return line.kind !== 'subtask' || other.kind !== 'subtask' || (line.completed === other.completed && line.date === other.date)
  })
}

function shiftDay(day: string, days: number) {
  const date = parseDateKey(day)
  date.setDate(date.getDate() + days)
  return dateKey(date)
}

// A fresh copy of a page for a new task: new ids and every subtask unticked. Without `withNotes`
// only the subtasks come along. Their days move by `shiftDays` (to the next repeat), or are left
// off when it is null.
export function copyPage(page: PageLine[], withNotes: boolean, shiftDays: number | null = null): PageLine[] {
  return page.flatMap((line): PageLine[] => {
    if (line.kind === 'subtask') return [{ ...line, id: uid('line'), completed: false, date: line.date !== null && shiftDays !== null ? shiftDay(line.date, shiftDays) : null }]
    return withNotes ? [{ ...line, id: uid('line') }] : []
  })
}

export function textLine(text = ''): TextLine {
  return { id: uid('line'), kind: 'text', text }
}

export function subtaskLine(text = '', completed = false): Subtask {
  return { id: uid('line'), kind: 'subtask', text, completed, date: null }
}
