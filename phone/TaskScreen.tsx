import { Bell, CalendarClock, CalendarDays, Check, FilePlus2, List, Pause, Play, Plus, Repeat2, Star, Tag, Timer, Trash2, Undo2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { PageEditor, type PageEditorHandle } from '../src/components/PageEditor'
import { PageGlyph } from '../src/components/PageGlyph'
import { useTags } from '../src/components/Tags'
import { dateKey, formatDayKey, todayDate, todayKey } from '../src/format'
import { pageProgress } from '../src/page'
import { formatClock, formatSpent, isRunning, totalSeconds } from '../src/time'
import { useNow } from '../src/useNow'
import type { Recurrence, Task } from '../src/types'
import { useApi } from './api'
import { accentOf, BackBar, Empty } from './parts'

const pad = (value: number) => String(value).padStart(2, '0')
const toLocal = (iso: string | null) => { if (!iso) return ''; const date = new Date(iso); return `${dateKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}` }
const fromLocal = (value: string) => { const date = new Date(value); return value && Number.isFinite(date.getTime()) ? date.toISOString() : null }

export function TaskScreen({ id }: { id: string }) {
  const { data } = useApi()
  const task = data.tasks.find((item) => item.id === id)
  // It can be deleted on the Mac while it is open here.
  if (!task) return <><BackBar /><Empty icon={<Trash2 />} title="This task was deleted">You can bring it back from Recently deleted, under Lists.</Empty></>
  return <TaskDetails task={task} />
}

function TaskDetails({ task }: { task: Task }) {
  const { data, patch, complete, remove, back, start, pause } = useApi()
  const { tags } = useTags()
  const editor = useRef<PageEditorHandle>(null)
  const title = useRef<HTMLTextAreaElement>(null)
  const list = data.lists.find((item) => item.id === task.listId)
  const accent = accentOf(list?.color)
  const running = isRunning(task.time)
  const now = useNow(running, 1000)
  const { total, done, ratio } = pageProgress(task)
  const untitled = task.isPage ? 'Untitled page' : 'Untitled task'

  // Leaving the screen skips the title's blur, so a title left empty is filled in then.
  const latest = useRef({ title: task.title, untitled })
  useEffect(() => { latest.current = { title: task.title, untitled } })
  useEffect(() => () => { if (!latest.current.title.trim()) patch(task.id, { title: latest.current.untitled }) }, [task.id, patch])
  useLayoutEffect(() => { const element = title.current; if (element) { element.style.height = '0'; element.style.height = `${element.scrollHeight}px` } }, [task.title])

  const tomorrow = todayDate()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const addDay = (day: string) => { if (day && !task.focusDates.includes(day)) patch(task.id, { focusDates: [...task.focusDates, day].sort() }) }

  return (
    <div className={`screen ${accent.className}`} style={accent.style}>
      <BackBar>
        {task.listId !== null && <button type="button" className={`round-button ${task.starred ? 'is-starred' : ''}`} aria-label={task.starred ? 'Remove star' : 'Star'} aria-pressed={task.starred} onClick={() => patch(task.id, { starred: !task.starred })}><Star fill={task.starred ? 'currentColor' : 'none'} /></button>}
        <button type="button" className={`complete-pill ${task.completed ? 'is-on' : ''}`} aria-pressed={task.completed} onClick={() => complete(task.id, !task.completed)}><Check strokeWidth={2.5} />{task.completed ? 'Completed' : 'Complete'}</button>
      </BackBar>
      <main className="scroll task-screen">
        <div className="task-head">
          {task.isPage && <PageGlyph progress={ratio} done={task.completed} />}
          <textarea ref={title} rows={1} maxLength={500} className={task.completed ? 'is-done' : ''} value={task.title} aria-label="Title" enterKeyHint="done"
            onChange={(event) => patch(task.id, { title: event.target.value.replace(/\n/g, ' ') })}
            onBlur={(event) => patch(task.id, { title: event.currentTarget.value.trim() || untitled })}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() } }} />
        </div>
        {task.isPage && total > 0 && <div className="task-progress"><span><i style={{ transform: `scaleX(${ratio})` }} /></span>{done} of {total} done</div>}

        <div className="task-page-lines">
          <PageEditor ref={editor} variant="page" lines={task.page} onChange={(page) => patch(task.id, { page })} placeholder={task.isPage ? 'Write something' : 'Notes'} label="Notes and subtasks" onLeaveTop={() => title.current?.focus()} />
          <button type="button" className="line-button" onMouseDown={(event) => event.preventDefault()} onClick={() => editor.current?.addSubtask()}><Plus />{task.isPage ? 'Add task' : 'Add subtask'}</button>
        </div>

        <div className="fields">
          <label className="field"><List /><span>List</span>
            <select value={task.listId ?? ''} onChange={(event) => patch(task.id, { listId: event.target.value || null })}>
              {task.listId === null && <option value="">Calendar only</option>}
              {[...data.lists].sort((a, b) => a.sortOrder - b.sortOrder).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <div className="field is-tall"><CalendarDays /><span>Days</span>
            <div className="chips is-wrapped">
              {task.focusDates.filter((day) => day >= todayKey() || task.focusDates.length <= 6).map((day) => <button type="button" key={day} className="is-on" aria-label={`Remove ${formatDayKey(day)}`} onClick={() => patch(task.id, { focusDates: task.focusDates.filter((item) => item !== day) })}>{formatDayKey(day)}<X /></button>)}
              {[todayKey(), dateKey(tomorrow)].filter((day) => !task.focusDates.includes(day)).map((day) => <button type="button" key={day} onClick={() => addDay(day)}><Plus />{formatDayKey(day)}</button>)}
              <label><CalendarDays />Pick<input type="date" aria-label="Add a day" value="" onChange={(event) => addDay(event.target.value)} /></label>
            </div>
          </div>
          <Moment icon={<CalendarClock />} name="Due" value={task.dueAt} hour={18} onChange={(dueAt) => patch(task.id, { dueAt })} />
          <Moment icon={<Bell />} name="Remind me" value={task.reminderAt} hour={null} onChange={(reminderAt) => patch(task.id, { reminderAt })} />
          <label className="field"><Repeat2 /><span>Repeat</span>
            <select value={task.recurrence} onChange={(event) => patch(task.id, { recurrence: event.target.value as Recurrence })}>
              <option value="none">Never</option><option value="daily">Every day</option><option value="weekdays">Every weekday</option><option value="weekly">Every week</option><option value="monthly">Every month</option><option value="yearly">Every year</option>
            </select>
          </label>
          {tags.length > 0 && <div className="field is-tall"><Tag /><span>Tags</span>
            <div className="chips is-wrapped">{tags.map((tag) => { const on = task.tagIds.includes(tag.id); return <button type="button" key={tag.id} className={on ? 'is-on is-accented' : ''} style={{ '--list-accent': tag.color } as React.CSSProperties} aria-pressed={on} onClick={() => patch(task.id, { tagIds: on ? task.tagIds.filter((item) => item !== tag.id) : [...task.tagIds, tag.id] })}><i className="dot" style={{ background: tag.color }} />{tag.name}</button> })}</div>
          </div>}
          <div className="field"><Timer /><span>Time spent</span>
            <b className={running ? 'is-running' : ''}>{running ? formatClock(totalSeconds(task.time, now)) : formatSpent(totalSeconds(task.time))}</b>
            <button type="button" className="time-button" aria-label={running ? 'Pause the stopwatch' : 'Start the stopwatch'} onClick={() => (running ? pause(task.id) : start(task.id))}>{running ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}{running ? 'Pause' : 'Start'}</button>
          </div>
        </div>

        <div className="task-foot">
          {task.isPage
            ? <button type="button" className="line-button" onClick={() => patch(task.id, { isPage: false })}><Undo2 />Turn back into a task</button>
            : <button type="button" className="line-button" onClick={() => patch(task.id, { isPage: true })}><FilePlus2 />Make a page</button>}
          <button type="button" className="line-button is-danger" onClick={() => { back(); remove(task.id) }}><Trash2 />{task.isPage ? 'Delete page' : 'Delete task'}</button>
        </div>
      </main>
    </div>
  )
}

// A date and time with the phone's own picker. Empty, it offers a first value to start from.
function Moment({ icon, name, value, hour, onChange }: { icon: React.ReactNode; name: string; value: string | null; hour: number | null; onChange: (value: string | null) => void }) {
  const suggest = () => {
    const date = new Date()
    if (hour === null) date.setHours(date.getHours() + 1, 0, 0, 0)
    else { if (date.getHours() >= hour) date.setDate(date.getDate() + 1); date.setHours(hour, 0, 0, 0) }
    onChange(date.toISOString())
  }
  return (
    <div className="field">{icon}<span>{name}</span>
      {value ? <><input type="datetime-local" aria-label={name} value={toLocal(value)} onChange={(event) => { const next = fromLocal(event.target.value); if (next) onChange(next) }} /><button type="button" className="field-clear" aria-label={`Remove ${name.toLowerCase()}`} onClick={() => onChange(null)}><X /></button></>
        : <button type="button" className="field-add" onClick={suggest}>Add</button>}
    </div>
  )
}
