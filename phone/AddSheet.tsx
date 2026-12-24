import { ArrowUp, CalendarDays } from 'lucide-react'
import { useState } from 'react'
import { ListRing } from '../src/components/ListRing'
import { dateKey, formatDayKey, todayDate, todayKey } from '../src/format'
import { useApi } from './api'
import { Sheet } from './Sheet'

export interface AddDefaults { listId?: string | null; day: string | null; starred?: boolean }

const LAST = 'knot.last-list'
const CALENDAR = 'calendar'

// Write a task, say where it goes and when, and carry on with the next one.
export function AddSheet({ defaults, onClose }: { defaults: AddDefaults; onClose: () => void }) {
  const { data, add, say } = useApi()
  const lists = [...data.lists].sort((a, b) => a.sortOrder - b.sortOrder)
  const [title, setTitle] = useState('')
  const [listId, setListId] = useState<string | null>(() => {
    if (defaults.listId !== undefined) return defaults.listId
    let last: string | null = null
    try { last = localStorage.getItem(LAST) } catch { /* the first list then */ }
    if (last === CALENDAR && defaults.day) return null
    return lists.find((list) => list.id === last)?.id ?? lists[0]?.id ?? null
  })
  const [day, setDay] = useState(defaults.day ?? (listId === null ? todayKey() : null))
  const tomorrow = todayDate()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const quick = [todayKey(), dateKey(tomorrow)]
  const choose = (id: string | null) => {
    setListId(id)
    if (id === null && !day) setDay(todayKey()) // a task that is only on the calendar needs a day
    if (defaults.listId === undefined) try { localStorage.setItem(LAST, id ?? CALENDAR) } catch { /* not remembered */ }
  }
  const submit = () => {
    if (!title.trim()) return onClose()
    add({ title, listId, day, starred: defaults.starred && listId !== null })
    say({ text: day && day !== todayKey() ? `Added for ${formatDayKey(day)}` : 'Added' })
    setTitle('')
  }
  // Tapping a choice shouldn't put the keyboard away.
  const hold = (event: React.MouseEvent) => event.preventDefault()
  return (
    <Sheet title="New task" className="add-sheet" onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); submit() }}>
        <div className="add-line">
          <input className="add-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="New task" aria-label="Task title" enterKeyHint="done" maxLength={500} autoComplete="off" />
          <button type="submit" className="add-send" aria-label="Add task" disabled={!title.trim()} onMouseDown={hold}><ArrowUp /></button>
        </div>
        <div className="chips" onMouseDown={hold}>
          {quick.map((key) => <button type="button" key={key} className={day === key ? 'is-on' : ''} aria-pressed={day === key} onClick={() => setDay(day === key && listId !== null ? null : key)}>{formatDayKey(key)}</button>)}
          <label className={day && !quick.includes(day) ? 'is-on' : ''}><CalendarDays />{day && !quick.includes(day) ? formatDayKey(day) : 'Pick a day'}<input type="date" aria-label="Pick a day" value={day ?? ''} onChange={(event) => { if (event.target.value) setDay(event.target.value); else if (listId !== null) setDay(null) }} /></label>
        </div>
        <div className="chips" onMouseDown={hold}>
          {lists.map((list) => <button type="button" key={list.id} className={listId === list.id ? 'is-on is-accented' : ''} style={{ '--list-accent': list.color } as React.CSSProperties} aria-pressed={listId === list.id} onClick={() => choose(list.id)}><ListRing color={list.color} />{list.name}</button>)}
          <button type="button" className={listId === null ? 'is-on' : ''} aria-pressed={listId === null} onClick={() => choose(null)}>Calendar only</button>
        </div>
      </form>
    </Sheet>
  )
}
