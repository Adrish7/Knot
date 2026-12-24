import { Bell, Calendar, Check, ChevronLeft, ChevronRight, Repeat2, Settings2, Star, X } from 'lucide-react'
import { useState } from 'react'
import { formatDayKey, formatDue, isOverdue, isToday as isDueToday, todayKey } from '../src/format'
import { completedSubtasks, currentSubtasks, pageProgress, subtasksOf } from '../src/page'
import { PageGlyph } from '../src/components/PageGlyph'
import { TagChips } from '../src/components/Tags'
import { formatClock, formatSpent, hasTime, isRunning, totalSeconds } from '../src/time'
import { useNow } from '../src/useNow'
import type { Task } from '../src/types'
import { useApi } from './api'

export function TabHeader({ title, subline, icon, color, children }: { title: string; subline?: React.ReactNode; icon: React.ReactNode; color: string; children?: React.ReactNode }) {
  const { open } = useApi()
  return (
    <header className="tab-header" style={{ '--page-color': color } as React.CSSProperties}>
      <span className="tab-icon">{icon}</span>
      <div><h1>{title}</h1>{subline && <p>{subline}</p>}</div>
      {children}
      <button type="button" className="round-button" aria-label="Settings" onClick={() => open({ kind: 'settings' })}><Settings2 /></button>
    </header>
  )
}

export function BackBar({ label = 'Back', children }: { label?: string; children?: React.ReactNode }) {
  const { back } = useApi()
  return <header className="back-bar"><button type="button" className="back-button" onClick={back}><ChevronLeft /><span>{label}</span></button><div>{children}</div></header>
}

export function Empty({ icon, title, children }: { icon: React.ReactNode; title: string; children?: React.ReactNode }) {
  return <div className="empty">{icon}<h2>{title}</h2>{children && <p>{children}</p>}</div>
}

export const accentOf = (color?: string) => color ? { className: 'is-accented', style: { '--list-accent': color } as React.CSSProperties } : { className: '', style: undefined }

interface RowProps {
  task: Task
  // On a day, a tick means done that day; without one it completes the task.
  day?: string
  showList?: boolean
  due?: boolean // here because it is due, so the day's own mark doesn't apply
}

export function TaskRow({ task, day, showList = true, due = false }: RowProps) {
  const { data, open, complete, markDay, toggleSubtask, patch } = useApi()
  const [leaving, setLeaving] = useState(false)
  const list = data.lists.find((item) => item.id === task.listId)
  const accent = accentOf(list?.color)
  const byDay = day !== undefined && !due
  const mark = byDay ? task.focusStatus[day] : undefined
  const done = task.completed || leaving || mark === 'done'
  const subtasks = subtasksOf(task)
  const shown = day === todayKey() || day === undefined ? currentSubtasks(task) : []
  const tick = () => {
    if (byDay && !task.completed) return markDay(task.id, day, mark === 'done' ? 'missed' : mark === 'missed' ? null : 'done')
    if (task.completed) return complete(task.id, false)
    // Seen ticked for a moment before it goes.
    setLeaving(true)
    window.setTimeout(() => { complete(task.id, true); setLeaving(false) }, 320)
  }
  const label = mark === 'done' ? `${task.title}: done this day` : mark === 'missed' ? `${task.title}: not done this day` : `${task.completed ? 'Reopen' : 'Complete'} ${task.title}`
  return (
    <div className={`row ${accent.className} ${done ? 'is-done' : ''} ${mark === 'missed' ? 'is-missed' : ''} ${leaving ? 'is-leaving' : ''}`} style={accent.style}>
      <button type="button" className="row-check" onClick={tick} aria-label={label} aria-pressed={done}>
        <span>{done ? <Check strokeWidth={3} /> : mark === 'missed' ? <X strokeWidth={3} /> : null}</span>
      </button>
      <button type="button" className="row-body" onClick={() => open({ kind: 'task', id: task.id })}>
        <span className="row-title">{task.isPage && <PageGlyph progress={pageProgress(task).ratio} done={task.completed} />}{task.title}</span>
        <span className="row-meta">
          {showList && list && <span><i className="dot" style={{ background: list.color }} />{list.name}</span>}
          {task.dueAt && <span className={isOverdue(task) ? 'overdue' : isDueToday(task.dueAt) ? 'is-due-today' : ''}><Calendar />{formatDue(task.dueAt)}</span>}
          {task.reminderAt && Date.parse(task.reminderAt) > Date.now() && <span aria-label="Has a reminder"><Bell /></span>}
          {task.recurrence !== 'none' && <span aria-label="Repeats"><Repeat2 /></span>}
          {subtasks.length > 0 && <span><Check />{completedSubtasks(task)}/{subtasks.length}</span>}
          <TimeOn task={task} />
          <TagChips tagIds={task.tagIds} />
        </span>
      </button>
      {task.listId !== null && <button type="button" className={`row-star ${task.starred ? 'is-on' : ''}`} aria-label={task.starred ? 'Remove star' : 'Star'} aria-pressed={task.starred} onClick={() => patch(task.id, { starred: !task.starred })}><Star fill={task.starred ? 'currentColor' : 'none'} /></button>}
      {shown.length > 0 && (
        <div className="row-subtasks">
          {shown.map((subtask) => (
            <button type="button" key={subtask.id} className={subtask.completed ? 'is-done' : ''} aria-pressed={subtask.completed} onClick={() => toggleSubtask(task.id, subtask.id)}>
              <span className="mini-check">{subtask.completed && <Check strokeWidth={3} />}</span><span>{subtask.text}</span>
              {subtask.date !== todayKey() && <small>{formatDayKey(subtask.date!)}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function TimeOn({ task }: { task: Task }) {
  const running = isRunning(task.time)
  const now = useNow(running, 1000)
  if (running) return <span className="is-running"><i className="run-dot" />{formatClock(totalSeconds(task.time, now))}</span>
  return hasTime(task.time) && totalSeconds(task.time) >= 60 ? <span>{formatSpent(totalSeconds(task.time))}</span> : null
}

export function NavRow({ icon, name, count, color, onOpen, nested = false }: { icon: React.ReactNode; name: string; count?: number; color?: string; onOpen: () => void; nested?: boolean }) {
  return (
    <button type="button" className={`nav-row ${nested ? 'is-nested' : ''}`} style={color ? { '--page-color': color } as React.CSSProperties : undefined} onClick={onOpen}>
      <span className="nav-icon">{icon}</span><span className="nav-name">{name}</span>{count ? <span className="nav-count">{count}</span> : null}<ChevronRight className="nav-go" />
    </button>
  )
}
