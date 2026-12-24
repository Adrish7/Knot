import { Check, ChevronDown, Pause, Play, Timer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { sortStopwatch } from '../src/data'
import { dayKeyOf, isForToday, todayKey } from '../src/format'
import { dayBalance } from '../src/tags'
import { daySeconds, formatClock, formatSpent, hasTime, isRunning, totalSeconds } from '../src/time'
import { useNow } from '../src/useNow'
import type { Task } from '../src/types'
import { isDoneOn, useApi } from './api'
import { TabHeader } from './parts'

const OPEN = 'open'

export function StopwatchTab({ active }: { active: boolean }) {
  const { data, start, pause, markToday, open } = useApi()
  const runningTask = data.tasks.find((task) => isRunning(task.time))
  const anyRunning = Boolean(runningTask) || isRunning(data.stopwatch)
  const now = useNow(anyRunning && active, 500)
  const today = todayKey()
  const [target, setTarget] = useState<string | null>(runningTask?.id ?? null)
  // Whatever starts running, here or on the Mac, is what the page shows.
  const runningKey = runningTask?.id ?? (isRunning(data.stopwatch) ? OPEN : '')
  useEffect(() => { if (runningKey) setTarget(runningKey === OPEN ? null : runningKey) }, [runningKey])

  const task = target ? data.tasks.find((item) => item.id === target) ?? null : null
  const track = task ? task.time : data.stopwatch
  const running = isRunning(track)
  const colorOf = (item: Task) => data.lists.find((list) => list.id === item.listId)?.color ?? 'var(--c-timer)'
  const nameOf = (item: Task) => data.lists.find((list) => list.id === item.listId)?.name ?? 'Calendar only'
  const rows = sortStopwatch(data.tasks.filter((item) => isRunning(item.time) || daySeconds(item.time, today, now) > 0
    || (isForToday(item) && (!item.completed || (item.completedAt !== null && dayKeyOf(new Date(item.completedAt)) === today)))))
  const others = data.tasks.filter((item) => !item.completed && item.listId !== null && !rows.includes(item))
  const day = dayBalance(data.tasks, data.stopwatch, data.tags, today, now)

  return (
    <>
      <TabHeader title="Stopwatch" subline={day.work >= 60 ? `Today ${formatSpent(day.work)}${day.breaks >= 60 ? ` · ${formatSpent(day.breaks)} on breaks` : ''}` : 'Nothing timed yet today'} icon={<Timer />} color="var(--c-timer)" />
      <main className="scroll">
        <div className="clock" style={{ '--face-color': task ? colorOf(task) : 'var(--c-timer)' } as React.CSSProperties}>
          <label className="clock-target">
            <span>{task?.title ?? 'Open stopwatch'}</span><ChevronDown />
            <select aria-label="What the stopwatch is timing" value={target ?? OPEN} onChange={(event) => setTarget(event.target.value === OPEN ? null : event.target.value)}>
              <option value={OPEN}>Open stopwatch</option>
              {[...rows, ...others].filter((item) => !item.completed || item.id === target).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          <div className={`clock-time ${running ? 'is-running' : ''}`} role="timer">{formatClock(totalSeconds(track, now))}</div>
          <button type="button" className={`clock-button ${running ? 'is-running' : ''}`} onClick={() => (running ? pause(target) : start(target))}>{running ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}{running ? 'Pause' : hasTime(track, now) ? 'Resume' : 'Start'}</button>
        </div>
        {rows.length > 0 && <section>
          <h2 className="section-title">Today</h2>
          {rows.map((item) => {
            const done = isDoneOn(item, today)
            const on = isRunning(item.time)
            const seconds = daySeconds(item.time, today, now)
            return (
              <div key={item.id} className={`row is-accented ${done ? 'is-done' : ''}`} style={{ '--list-accent': colorOf(item) } as React.CSSProperties}>
                <button type="button" className="row-check" aria-pressed={done} aria-label={`${item.title}: ${done ? 'done today' : 'mark done for today'}`} onClick={() => markToday(item.id, !done)}><span>{done && <Check strokeWidth={3} />}</span></button>
                <button type="button" className="row-body" onClick={() => open({ kind: 'task', id: item.id })}><span className="row-title">{item.title}</span><span className="row-meta"><span>{nameOf(item)}</span></span></button>
                <span className={`row-time ${on ? 'is-running' : ''}`}>{on ? formatClock(seconds) : seconds >= 60 ? formatSpent(seconds) : ''}</span>
                <button type="button" className="row-play" aria-label={on ? `Pause ${item.title}` : `Start ${item.title}`} onClick={() => (on ? pause(item.id) : start(item.id))}>{on ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}</button>
              </div>
            )
          })}
        </section>}
      </main>
    </>
  )
}
