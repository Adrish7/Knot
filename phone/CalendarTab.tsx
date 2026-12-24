import { CalendarDays, Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { sortFocusDay } from '../src/data'
import { dateKey, dayKeyOf, parseDateKey, todayKey } from '../src/format'
import { subtasksOf } from '../src/page'
import { dayBalance } from '../src/tags'
import { formatSpent } from '../src/time'
import type { Subtask, Task } from '../src/types'
import { useApi } from './api'
import { accentOf, TabHeader, TaskRow } from './parts'

const monthName = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
const dayName = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
const letters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] // weeks start on Monday, as on the Mac

interface Day { focus: Task[]; due: Task[]; subtasks: { task: Task; subtask: Subtask }[] }

export function CalendarTab({ day, onDay }: { day: string; onDay: (day: string) => void }) {
  const { data, toggleSubtask, open } = useApi()
  const picked = parseDateKey(day)
  const [month, setMonth] = useState(() => new Date(picked.getFullYear(), picked.getMonth(), 1))
  const [shownFor, setShownFor] = useState(day)
  if (shownFor !== day) { setShownFor(day); setMonth(new Date(picked.getFullYear(), picked.getMonth(), 1)) }
  const today = todayKey()

  const byDay = useMemo(() => {
    const map = new Map<string, Day>()
    const on = (key: string) => { let value = map.get(key); if (!value) map.set(key, value = { focus: [], due: [], subtasks: [] }); return value }
    for (const task of data.tasks) {
      for (const key of task.focusDates) on(key).focus.push(task)
      if (task.dueAt && !task.completed) { const key = dayKeyOf(new Date(task.dueAt)); if (!task.focusDates.includes(key)) on(key).due.push(task) }
      for (const subtask of subtasksOf(task)) if (subtask.date) on(subtask.date).subtasks.push({ task, subtask })
    }
    return map
  }, [data.tasks])
  const colorOf = (task: Task) => data.lists.find((list) => list.id === task.listId)?.color ?? 'var(--c-calendar)'

  const days = useMemo(() => {
    const lead = (month.getDay() + 6) % 7
    const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
    return Array.from({ length: Math.ceil((lead + count) / 7) * 7 }, (_, index) => new Date(month.getFullYear(), month.getMonth(), index - lead + 1))
  }, [month])
  const turn = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1))
  const touch = useRef<{ x: number; y: number } | null>(null)

  const items = byDay.get(day) ?? { focus: [], due: [], subtasks: [] }
  const total = dayBalance(data.tasks, data.stopwatch, data.tags, day, Date.now()).work
  const nothing = items.focus.length + items.due.length + items.subtasks.length === 0

  return (
    <>
      <TabHeader title="Calendar" icon={<CalendarDays />} color="var(--c-calendar)">
        {(day !== today || month.getMonth() !== parseDateKey(today).getMonth()) && <button type="button" className="text-button" onClick={() => { onDay(today); const now = parseDateKey(today); setMonth(new Date(now.getFullYear(), now.getMonth(), 1)) }}>Today</button>}
      </TabHeader>
      <main className="scroll">
        <div
          className="month"
          onTouchStart={(event) => { touch.current = { x: event.touches[0].clientX, y: event.touches[0].clientY } }}
          onTouchEnd={(event) => {
            if (!touch.current) return
            const x = event.changedTouches[0].clientX - touch.current.x
            const y = event.changedTouches[0].clientY - touch.current.y
            if (Math.abs(x) > 50 && Math.abs(x) > Math.abs(y) * 1.5) turn(x < 0 ? 1 : -1)
            touch.current = null
          }}
        >
          <div className="month-bar">
            <button type="button" className="round-button" aria-label="Previous month" onClick={() => turn(-1)}><ChevronLeft /></button>
            <h2>{monthName.format(month)}</h2>
            <button type="button" className="round-button" aria-label="Next month" onClick={() => turn(1)}><ChevronRight /></button>
          </div>
          <div className="month-grid">
            {letters.map((letter, index) => <span key={index} className="month-letter" aria-hidden="true">{letter}</span>)}
            {days.map((date) => {
              const key = dateKey(date)
              const on = byDay.get(key)
              const marks = on ? [
                ...on.focus.map((task) => ({ color: colorOf(task), done: task.completed || task.focusStatus[key] === 'done' })),
                ...on.due.map((task) => ({ color: colorOf(task), done: false })),
                ...on.subtasks.map(({ task, subtask }) => ({ color: colorOf(task), done: subtask.completed })),
              ] : []
              return (
                <button type="button" key={key} className={`month-day ${date.getMonth() !== month.getMonth() ? 'is-outside' : ''} ${key === today ? 'is-today' : ''} ${key === day ? 'is-picked' : ''}`} aria-pressed={key === day} aria-label={`${dayName.format(date)}, ${marks.length} ${marks.length === 1 ? 'task' : 'tasks'}`} onClick={() => onDay(key)}>
                  <span>{date.getDate()}</span>
                  <i>{marks.slice(0, 4).map((mark, index) => <b key={index} className={mark.done ? 'is-done' : ''} style={{ background: mark.color }} />)}</i>
                </button>
              )
            })}
          </div>
        </div>

        <section>
          <h2 className="section-title">{day === today ? 'Today' : dayName.format(picked)}{total >= 60 && <span>{formatSpent(total)}</span>}</h2>
          {sortFocusDay(items.focus, day).map((task) => <TaskRow key={task.id} task={task} day={day} />)}
          {items.due.map((task) => <TaskRow key={`due-${task.id}`} task={task} day={day} due />)}
          {items.subtasks.map(({ task, subtask }) => {
            const accent = accentOf(data.lists.find((list) => list.id === task.listId)?.color)
            return (
              <div key={subtask.id} className={`row ${accent.className} ${subtask.completed ? 'is-done' : ''}`} style={accent.style}>
                <button type="button" className="row-check is-small" aria-pressed={subtask.completed} aria-label={`Complete ${subtask.text}`} onClick={() => toggleSubtask(task.id, subtask.id)}><span>{subtask.completed && <Check strokeWidth={3} />}</span></button>
                <button type="button" className="row-body" onClick={() => open({ kind: 'task', id: task.id })}><span className="row-title">{subtask.text}</span><span className="row-meta"><span>In {task.title}</span></span></button>
              </div>
            )
          })}
          {nothing && <p className="quiet">Nothing planned.</p>}
        </section>
      </main>
    </>
  )
}
