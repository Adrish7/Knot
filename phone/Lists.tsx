import { CheckCircle2, ChevronRight, Ellipsis, List as ListIcon, Plus, RotateCcw, Search, Star, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { ListRing, listProgress } from '../src/components/ListRing'
import { PageGlyph } from '../src/components/PageGlyph'
import { palette, sortStarred } from '../src/data'
import { timeAgo } from '../src/format'
import { pageProgress, pageText } from '../src/page'
import { sortTags } from '../src/tags'
import { useApi } from './api'
import { accentOf, BackBar, Empty, NavRow, TabHeader, TaskRow } from './parts'
import { Sheet } from './Sheet'

export function ListsTab() {
  const { data, open, addList } = useApi()
  const [query, setQuery] = useState('')
  const [making, setMaking] = useState(false)
  const lists = [...data.lists].sort((a, b) => a.sortOrder - b.sortOrder)
  const needle = query.trim().toLowerCase()
  const tags = sortTags(data.tags)
  const found = needle ? data.tasks.filter((task) => `${task.title} ${pageText(task)} ${tags.filter((tag) => task.tagIds.includes(tag.id)).map((tag) => tag.name).join(' ')}`.toLowerCase().includes(needle)).sort((a, b) => Number(a.completed) - Number(b.completed)) : []
  const starred = data.tasks.filter((task) => task.listId !== null && task.starred && !task.completed).length
  return (
    <>
      <TabHeader title="Lists" icon={<ListIcon />} color="var(--c-all)" />
      <main className="scroll">
        <label className="search"><Search /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search tasks" aria-label="Search tasks" enterKeyHint="search" onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />{query && <button type="button" aria-label="Clear" onClick={() => setQuery('')}><X /></button>}</label>
        {needle ? (
          found.length > 0 ? <section>{found.slice(0, 80).map((task) => <TaskRow key={task.id} task={task} />)}{found.length > 80 && <p className="quiet">{found.length - 80} more. Keep typing to narrow it down.</p>}</section>
            : <Empty icon={<Search />} title="No tasks found">Nothing matches “{query.trim()}”.</Empty>
        ) : <>
          <section>
            {lists.map((list) => {
              const tasks = data.tasks.filter((task) => task.listId === list.id)
              const left = tasks.filter((task) => !task.completed)
              return (
                <div key={list.id}>
                  <NavRow icon={<ListRing color={list.color} progress={listProgress(left.length, tasks.length - left.length)} />} name={list.name} count={left.length} onOpen={() => open({ kind: 'list', id: list.id })} />
                  {left.filter((task) => task.isPage).map((task) => <NavRow key={task.id} nested icon={<PageGlyph progress={pageProgress(task).ratio} />} name={task.title} color={list.color} onOpen={() => open({ kind: 'task', id: task.id })} />)}
                </div>
              )
            })}
            <button type="button" className="nav-row is-new" onClick={() => setMaking(true)}><span className="nav-icon"><Plus /></span><span className="nav-name">New list</span></button>
          </section>
          <section>
            <NavRow icon={<Star fill="currentColor" />} name="Starred" count={starred} color="var(--c-starred)" onOpen={() => open({ kind: 'view', view: 'starred' })} />
            <NavRow icon={<CheckCircle2 />} name="Completed" color="var(--c-done)" onOpen={() => open({ kind: 'view', view: 'completed' })} />
            <NavRow icon={<Trash2 />} name="Recently deleted" count={data.trash.length} color="var(--c-trash)" onOpen={() => open({ kind: 'view', view: 'trash' })} />
          </section>
        </>}
      </main>
      {making && <ListSheet title="New list" name="" color={palette[data.lists.length % palette.length]} action="Create" onClose={() => setMaking(false)} onDone={(name, color) => { setMaking(false); open({ kind: 'list', id: addList(name, color) }) }} />}
    </>
  )
}

function ListSheet({ title, name: startName, color: startColor, action, onClose, onDone }: { title: string; name: string; color: string; action: string; onClose: () => void; onDone: (name: string, color: string) => void }) {
  const [name, setName] = useState(startName)
  const [color, setColor] = useState(startColor)
  return (
    <Sheet title={title} onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); if (name.trim()) onDone(name.trim(), color) }}>
        <input className="sheet-field" value={name} autoFocus maxLength={120} onChange={(event) => setName(event.target.value)} placeholder="List name" aria-label="List name" />
        <div className="colors" role="radiogroup" aria-label="Colour">{palette.map((option, index) => <button type="button" key={option} role="radio" aria-checked={option === color} aria-label={`Colour ${index + 1}`} className={option === color ? 'is-on' : ''} style={{ background: option }} onClick={() => setColor(option)} />)}</div>
        <button type="submit" className="phone-button" disabled={!name.trim()}>{action}</button>
      </form>
    </Sheet>
  )
}

export function ListScreen({ id }: { id: string }) {
  const { data, back, patchList, removeList, say } = useApi()
  const [menu, setMenu] = useState<'menu' | 'edit' | 'delete' | null>(null)
  const [showDone, setShowDone] = useState(false)
  const list = data.lists.find((item) => item.id === id)
  if (!list) return <><BackBar label="Lists" /><Empty icon={<ListIcon />} title="This list was deleted">Its tasks are in Recently deleted.</Empty></>
  const accent = accentOf(list.color)
  const tasks = data.tasks.filter((task) => task.listId === id)
  const left = tasks.filter((task) => !task.completed).sort((a, b) => a.sortOrder - b.sortOrder)
  const done = tasks.filter((task) => task.completed).sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
  return (
    <div className={`screen ${accent.className}`} style={accent.style}>
      <BackBar label="Lists"><button type="button" className="round-button" aria-label="List options" onClick={() => setMenu('menu')}><Ellipsis /></button></BackBar>
      <main className="scroll">
        <div className="screen-title"><ListRing color={list.color} progress={listProgress(left.length, done.length)} /><h1>{list.name}</h1></div>
        {left.length > 0 ? <section>{left.map((task) => <TaskRow key={task.id} task={task} showList={false} />)}</section>
          : <Empty icon={<ListRing color={list.color} progress={1} />} title={done.length > 0 ? 'All done' : 'Nothing here yet'}>Tap + to add a task to this list.</Empty>}
        {done.length > 0 && <section>
          <button type="button" className={`fold ${showDone ? 'is-open' : ''}`} aria-expanded={showDone} onClick={() => setShowDone(!showDone)}><ChevronRight />Completed<span>{done.length}</span></button>
          {showDone && done.slice(0, 100).map((task) => <TaskRow key={task.id} task={task} showList={false} />)}
        </section>}
      </main>
      {menu === 'menu' && <Sheet title={list.name} onClose={() => setMenu(null)}>
        <button type="button" className="sheet-row" onClick={() => setMenu('edit')}>Rename or change colour</button>
        <button type="button" className="sheet-row is-danger" onClick={() => setMenu('delete')}>Delete list</button>
      </Sheet>}
      {menu === 'edit' && <ListSheet title="Edit list" name={list.name} color={list.color} action="Save" onClose={() => setMenu(null)} onDone={(name, color) => { patchList(id, { name, color }); setMenu(null) }} />}
      {menu === 'delete' && <Sheet title={`Delete “${list.name}”?`} onClose={() => setMenu(null)}>
        <p className="sheet-text">{tasks.length > 0 ? `Its ${tasks.length} ${tasks.length === 1 ? 'task moves' : 'tasks move'} to Recently deleted, on your Mac too.` : 'It will be deleted on your Mac too.'}</p>
        <button type="button" className="phone-button is-danger" onClick={() => { setMenu(null); back(); removeList(id); say({ text: `${list.name} deleted` }) }}>Delete list</button>
      </Sheet>}
    </div>
  )
}

export function ViewScreen({ view }: { view: 'starred' | 'completed' | 'trash' }) {
  const { data, restore } = useApi()
  if (view === 'trash') return (
    <>
      <BackBar label="Lists" />
      <main className="scroll">
        <div className="screen-title" style={{ color: 'var(--c-trash)' }}><Trash2 /><h1>Recently deleted</h1></div>
        {data.trash.length === 0 ? <Empty icon={<Trash2 />} title="Nothing here">Deleted tasks stay here for 30 days.</Empty>
          : <section>{data.trash.map(({ task, listName, deletedAt }) => (
            <div key={task.id} className="row is-plain">
              <div className="row-body"><span className="row-title">{task.title}</span><span className="row-meta"><span>{listName}</span><span>{timeAgo(deletedAt)}</span></span></div>
              <button type="button" className="text-button" onClick={() => restore(task.id)}><RotateCcw />Restore</button>
            </div>
          ))}</section>}
      </main>
    </>
  )
  const starred = view === 'starred'
  const tasks = starred ? sortStarred(data.tasks.filter((task) => task.listId !== null && task.starred && !task.completed))
    : data.tasks.filter((task) => task.listId !== null && task.completed).sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
  return (
    <>
      <BackBar label="Lists" />
      <main className="scroll">
        <div className="screen-title" style={{ color: starred ? 'var(--c-starred)' : 'var(--c-done)' }}>{starred ? <Star fill="currentColor" /> : <CheckCircle2 />}<h1>{starred ? 'Starred' : 'Completed'}</h1></div>
        {tasks.length > 0 ? <section>{tasks.slice(0, 200).map((task) => <TaskRow key={task.id} task={task} />)}</section>
          : <Empty icon={starred ? <Star /> : <CheckCircle2 />} title={starred ? 'No starred tasks' : 'Nothing completed yet'} />}
      </main>
    </>
  )
}
