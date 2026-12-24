import { Bell, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { sortFocusDay } from '../src/data'
import { isForToday, todayDate, todayKey } from '../src/format'
import type { SyncClient } from '../src/sync/client'
import { useApi } from './api'
import { notificationState, turnOnNotifications } from './notifications'
import { Empty, TabHeader, TaskRow } from './parts'

const longDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
const ASKED = 'knot.asked-notifications'

export function TodayTab({ client, synced }: { client: { readonly current: SyncClient | null }; synced: boolean }) {
  const { data } = useApi()
  const today = todayKey()
  const tasks = sortFocusDay(data.tasks.filter(isForToday), today)
  // The same tasks the Mac's Today page has, then what is only on the calendar.
  const listed = tasks.filter((task) => task.listId !== null && !task.completed)
  const planned = tasks.filter((task) => task.listId === null)
  const left = listed.length + planned.filter((task) => !task.completed && task.focusStatus[today] !== 'done').length
  return (
    <>
      <TabHeader title="Today" subline={longDate.format(todayDate())} icon={<Sun />} color="var(--c-today)" />
      <main className="scroll">
        <NotificationOffer client={client} synced={synced} />
        {listed.length > 0 && <section>{listed.map((task) => <TaskRow key={task.id} task={task} />)}</section>}
        {planned.length > 0 && <section>
          {listed.length > 0 && <h2 className="section-title">On the calendar</h2>}
          {planned.map((task) => <TaskRow key={task.id} task={task} day={today} showList={false} />)}
        </section>}
        {tasks.length === 0 || (listed.length === 0 && planned.length === 0) ? <Empty icon={<Sun />} title="Nothing for today">Tap + to add a task for today.</Empty>
          : left === 0 && <p className="all-done">Everything for today is done.</p>}
      </main>
    </>
  )
}

// Asked once, here, rather than the moment the app opens.
function NotificationOffer({ client, synced }: { client: { readonly current: SyncClient | null }; synced: boolean }) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!synced) return
    let asked = false
    try { asked = localStorage.getItem(ASKED) !== null } catch { /* asked again next time */ }
    if (!asked) void notificationState().then((state) => setShown(state === 'off')).catch(() => {})
  }, [synced])
  if (!shown) return null
  const settle = () => { setShown(false); try { localStorage.setItem(ASKED, 'yes') } catch { /* asked again next time */ } }
  return (
    <aside className="offer">
      <Bell />
      <div><b>Get reminders on this iPhone?</b><p>They arrive even when your Mac is off.</p></div>
      <div className="offer-actions">
        <button type="button" onClick={settle}>Not now</button>
        <button type="button" className="is-main" onClick={() => { if (client.current) void turnOnNotifications(client.current).catch(() => {}).finally(settle) }}>Turn on</button>
      </div>
    </aside>
  )
}
