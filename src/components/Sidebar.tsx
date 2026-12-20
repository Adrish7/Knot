import { CalendarDays, CheckCircle2, ChevronLeft, CircleArrowDown, Download, Ellipsis, Inbox, Leaf, MoonStar, PanelLeft, Plus, Power, RefreshCw, Search, Settings2, Star, Sun, Timer, Trash2, Upload, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { dayKeyOf, isForToday, todayKey } from '../format'
import { dayBalance, isBreakTask } from '../tags'
import { formatClock, formatSpent, isRunning, totalSeconds } from '../time'
import { useNow } from '../useNow'
import type { Task, TaskList, ThemeMode, TimeTrack, ViewId } from '../types'
import type { UpdateApi } from '../useUpdate'
import type { EnergyState, GrowthStage } from '../sanctuary'
import { HearthBadge } from './sanctuary/HearthBadge'
import { ListRing, listProgress } from './ListRing'
import { pageProgress } from '../page'
import { PageGlyph } from './PageGlyph'
import { useTags } from './Tags'

interface SidebarProps {
  collapsed: boolean
  lists: TaskList[]
  tasks: Task[]
  stopwatch: TimeTrack
  selectedView: ViewId
  openPageId: string | null // the page open in the workspace
  onOpenPage: (task: Task) => void
  completedCount: number
  trashCount: number
  launchAtLogin: boolean
  theme: ThemeMode
  query: string
  searchRef: React.RefObject<HTMLInputElement | null>
  onQuery: (value: string) => void
  onSelect: (view: ViewId) => void
  onCreateList: () => void
  onListMenu: (list: TaskList, anchor: HTMLElement) => void
  onRenameList: (listId: string, name: string) => void
  onToggle: () => void
  onLaunchAtLogin: (enabled: boolean) => void
  onTheme: (theme: ThemeMode) => void
  onExport?: () => void
  onImport?: () => void
  updates: UpdateApi
  onShowUpdate: () => void // opens the New update card at the top right
  buddy: { state: EnergyState; stage: GrowthStage; here: boolean } | null // here: the Sanctuary is open; null while it is turned off
  sanctuaryOn: boolean
  onSanctuary: (on: boolean) => void
  onBuddy: () => void
  onShowWhatsNew: () => void
}

export function Sidebar({ collapsed, lists, tasks, stopwatch, selectedView: view, openPageId, onOpenPage, completedCount, trashCount, launchAtLogin, theme, query, searchRef, onQuery, onSelect, onCreateList, onListMenu, onRenameList, onToggle, onLaunchAtLogin, onTheme, onExport, onImport, updates, onShowUpdate, buddy, sanctuaryOn, onSanctuary, onBuddy, onShowWhatsNew }: SidebarProps) {
  // While a page listed below is open, its own row is the one marked, not the view underneath.
  const pageListed = openPageId !== null && tasks.some((task) => task.id === openPageId && task.listId !== null && !task.completed)
  const selectedView = pageListed ? null : view
  const [editingListId, setEditingListId] = useState<string | null>(null)
  const [draftListName, setDraftListName] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const footerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!settingsOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (event.target instanceof Node && !footerRef.current?.contains(event.target)) setSettingsOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setSettingsOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [settingsOpen])

  const openTasks = tasks.filter((task) => task.listId !== null && !task.completed)
  const todayCount = openTasks.filter(isForToday).length
  const starredCount = openTasks.filter((task) => task.starred).length
  // Working time logged today (the day turns over at 6 AM) on every task still in the app, open or
  // completed, plus the open stopwatch; deleted tasks and break-tagged tasks do not count. Ticks
  // while anything runs.
  const { tags } = useTags()
  const runningTrack = tasks.find((task) => isRunning(task.time))?.time ?? (isRunning(stopwatch) ? stopwatch : null)
  const now = useNow(runningTrack !== null)
  const today = dayBalance(tasks, stopwatch, tags, todayKey(), now)
  const todayLabel = formatSpent(today.work)
  const allTimeLabel = formatSpent(tasks.reduce((sum, task) => isBreakTask(task, tags) ? sum : sum + totalSeconds(task.time, now), 0) + totalSeconds(stopwatch, now))
  // Hearth hops when a task is done, wherever it was done.
  const doneToday = tasks.filter((task) => task.focusStatus[todayKey()] === 'done' || (task.completed && task.completedAt !== null && dayKeyOf(new Date(task.completedAt)) === todayKey())).length
  const lastDone = useRef(doneToday)
  const [cheer, setCheer] = useState(false)
  useEffect(() => {
    const more = doneToday > lastDone.current
    lastDone.current = doneToday
    if (!more) return
    setCheer(true)
    const timer = window.setTimeout(() => setCheer(false), 760)
    return () => window.clearTimeout(timer)
  }, [doneToday])
  const todayHint = `${today.tasks === 0 ? 'Time spent today' : `Time spent today across ${today.tasks} ${today.tasks === 1 ? 'task' : 'tasks'}`}${today.breaks >= 60 ? `, not counting ${formatSpent(today.breaks)} of breaks` : ''}`

  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''}`}>
      <div className="sidebar-top">
        <button className="icon-button" onClick={onToggle} aria-label={collapsed ? 'Show sidebar' : 'Hide sidebar'} title={collapsed ? 'Show sidebar' : 'Hide sidebar'}>
          {collapsed ? <PanelLeft size={17} /> : <ChevronLeft size={17} />}
        </button>
      </div>

      <label className="sidebar-search">
        <Search size={14} />
        <input ref={searchRef} value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Search" aria-label="Search tasks" />
        {query ? <button type="button" className="search-clear" onClick={() => onQuery('')} aria-label="Clear search"><X size={10} strokeWidth={3} /></button> : <kbd>⌘K</kbd>}
      </label>

      {/* Views and lists scroll together, so the footer stays in reach however short the window. */}
      <div className="sidebar-scroll">
        <nav className="primary-nav" aria-label="Task views">
          <SidebarLink collapsed={collapsed} active={selectedView === 'all'} color="var(--c-all)" icon={<Inbox />} label="All tasks" count={openTasks.length} onClick={() => onSelect('all')} />
          <SidebarLink collapsed={collapsed} active={selectedView === 'today'} color="var(--c-today)" icon={<Sun />} label="Today" count={todayCount} onClick={() => onSelect('today')} />
          <SidebarLink collapsed={collapsed} active={selectedView === 'calendar'} color="var(--c-calendar)" icon={<CalendarDays />} label="Calendar" count={0} onClick={() => onSelect('calendar')} />
          <SidebarLink collapsed={collapsed} active={selectedView === 'starred'} color="var(--c-starred)" icon={<Star fill="currentColor" />} label="Starred" count={starredCount} onClick={() => onSelect('starred')} />
          <SidebarLink collapsed={collapsed} active={selectedView === 'stopwatch'} color="var(--c-timer)" icon={<Timer />} label="Stopwatch" count={runningTrack ? <span className="nav-live"><span className="run-dot" aria-hidden="true" />{formatClock(totalSeconds(runningTrack, now))}</span> : 0} onClick={() => onSelect('stopwatch')} />
          {sanctuaryOn && <SidebarLink collapsed={collapsed} active={selectedView === 'sanctuary'} color="var(--c-sanctuary)" icon={<MoonStar />} label="Sanctuary" count={0} onClick={() => onSelect('sanctuary')} data-tour="sanctuary-nav" />}
        </nav>
        <nav className="secondary-nav" aria-label="Archive">
          <SidebarLink collapsed={collapsed} active={selectedView === 'completed'} color="var(--c-done)" icon={<CheckCircle2 />} label="Completed" count={completedCount} onClick={() => onSelect('completed')} />
          <SidebarLink collapsed={collapsed} active={selectedView === 'trash'} color="var(--c-trash)" icon={<Trash2 />} label="Recently deleted" count={trashCount} onClick={() => onSelect('trash')} />
        </nav>

        <div className="sidebar-divider" />

        <div className="list-nav" aria-label="Lists">
          {lists.map((list) => {
            const open = tasks.filter((task) => task.listId === list.id && !task.completed).length
            const done = tasks.filter((task) => task.listId === list.id && task.completed).length
            const editing = editingListId === list.id
            const finishEdit = () => {
              const name = draftListName.trim()
              setEditingListId(null)
              if (name && name !== list.name) onRenameList(list.id, name)
            }
            const pages = tasks.filter((task) => task.isPage && task.listId === list.id && !task.completed).sort((a, b) => a.sortOrder - b.sortOrder)
            return (
              <Fragment key={list.id}>
              <div className={`list-nav-row ${selectedView === `list:${list.id}` ? 'active' : ''}`}>
                <div className="list-nav-main" role="button" tabIndex={editing ? -1 : 0} title={collapsed ? list.name : undefined} onClick={() => !editing && onSelect(`list:${list.id}`)} onKeyDown={(event) => {
                  if (!editing && (event.key === 'Enter' || event.key === ' ')) onSelect(`list:${list.id}`)
                }}>
                  <ListRing color={list.color} progress={listProgress(open, done)} />
                  {!collapsed && (editing ? (
                    <input
                      className="sidebar-list-name-input"
                      value={draftListName}
                      maxLength={120}
                      autoFocus
                      aria-label="List name"
                      onFocus={(event) => event.currentTarget.select()}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => setDraftListName(event.target.value)}
                      onBlur={finishEdit}
                      onKeyDown={(event) => {
                        event.stopPropagation()
                        if (event.key === 'Enter') finishEdit()
                        if (event.key === 'Escape') setEditingListId(null)
                      }}
                    />
                  ) : (
                    <span className="list-name" onDoubleClick={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      setDraftListName(list.name)
                      setEditingListId(list.id)
                    }} title="Double-click to rename">{list.name}</span>
                  ))}
                  {!collapsed && <span className="nav-count">{open || ''}</span>}
                </div>
                <button className="list-more" aria-label={`More options for ${list.name}`} aria-haspopup="menu" onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onListMenu(list, event.currentTarget) }}><Ellipsis size={15} /></button>
              </div>
              {pages.map((task) => {
                const { total, done, ratio } = pageProgress(task)
                return (
                  <button
                    key={task.id}
                    className={`page-nav-row ${openPageId === task.id ? 'active' : ''}`}
                    style={{ '--page-color': list.color } as React.CSSProperties}
                    onClick={() => onOpenPage(task)}
                    title={total === 0 ? task.title : `${task.title}, ${done} of ${total} done`}
                    aria-current={openPageId === task.id ? 'page' : undefined}
                  >
                    <PageGlyph progress={ratio} />
                    {!collapsed && <><span className="list-name">{task.title}</span><span className="nav-count">{total - done || ''}</span></>}
                  </button>
                )
              })}
              </Fragment>
            )
          })}
        </div>
      </div>

      <div className="sidebar-divider" />

      <div className="sidebar-total-row">
        <button className="sidebar-total" onClick={() => onSelect('stopwatch')} title={`${todayHint}: ${todayLabel}. All time: ${allTimeLabel}. Opens the stopwatch.`} aria-label={`Time today: ${todayLabel}. Open the stopwatch`}>
          <Timer />
          {!collapsed && <><span>Time today</span><span className="nav-count">{todayLabel}</span></>}
        </button>
        {!collapsed && buddy && <HearthBadge state={buddy.state} stage={buddy.stage} here={buddy.here} cheer={cheer} onClick={onBuddy} />}
      </div>

      <div className="sidebar-footer" ref={footerRef}>
        <button className="new-list-button" onClick={onCreateList} title="New list"><Plus size={16} />{!collapsed && <span>New list</span>}</button>
        <div className="sidebar-footer-actions">
          {updates.supported && <UpdateIcon updates={updates} onShowUpdate={onShowUpdate} />}
          <button className={`icon-button settings-button ${settingsOpen ? 'is-open' : ''}`} onClick={() => setSettingsOpen((open) => !open)} aria-label="Settings" aria-expanded={settingsOpen} aria-haspopup="dialog" title="Settings"><Settings2 size={16} /></button>
        </div>
        {settingsOpen && (
          <div className="settings-popover" role="dialog" aria-label="Settings">
            <div className="settings-label">Appearance</div>
            <div className="settings-row is-segmented">
              <div className="segmented" role="radiogroup" aria-label="Appearance">
                {(['system', 'light', 'dark'] as ThemeMode[]).map((mode) => (
                  <button key={mode} role="radio" aria-checked={theme === mode} className={theme === mode ? 'active' : ''} onClick={() => onTheme(mode)}>
                    {mode === 'system' ? 'Auto' : mode === 'light' ? 'Light' : 'Dark'}
                  </button>
                ))}
              </div>
            </div>
            <button className="settings-row settings-action" role="switch" aria-checked={launchAtLogin} onClick={() => onLaunchAtLogin(!launchAtLogin)}>
              <span><Power size={15} />Open at login</span>
              <span className={`switch ${launchAtLogin ? 'on' : ''}`} />
            </button>
            <button className="settings-row settings-action" role="switch" aria-checked={sanctuaryOn} onClick={() => onSanctuary(!sanctuaryOn)} title="The Sanctuary, Hearth and Cinder. Turned off, none of it is loaded, so Knot does less.">
              <span><Leaf size={15} />Sanctuary</span>
              <span className={`switch ${sanctuaryOn ? 'on' : ''}`} />
            </button>
            {sanctuaryOn && <button className="settings-row settings-action" onClick={() => { setSettingsOpen(false); onShowWhatsNew() }}>
              <span><MoonStar size={15} />Show what’s new</span>
            </button>}
            {onExport && onImport && <>
              <div className="settings-divider" />
              <button className="settings-row settings-action" onClick={() => { setSettingsOpen(false); onExport() }}>
                <span><Download size={15} />Export data…</span>
              </button>
              <button className="settings-row settings-action" onClick={() => { setSettingsOpen(false); onImport() }}>
                <span><Upload size={15} />Import data…</span>
              </button>
            </>}
            <div className="settings-divider" />
            <div className="settings-shortcuts">
              <span><span>Search</span><b><kbd>⌘</kbd><kbd>K</kbd></b></span>
              <span><span>New task</span><b><kbd>⌘</kbd><kbd>N</kbd></b></span>
            </div>
            {updates.supported && <>
              <div className="settings-divider" />
              {updates.update
                ? <button className="settings-row settings-action is-update" onClick={() => { setSettingsOpen(false); onShowUpdate() }}>
                  <span><CircleArrowDown size={15} />Update to {updates.update.version}</span>
                  {updates.version && <small className="settings-version">{updates.version}</small>}
                </button>
                : <button className="settings-row settings-action" onClick={updates.checkNow} disabled={updates.checking} title={updates.version ? `You have Knot ${updates.version}` : undefined}>
                  <span><RefreshCw size={15} className={updates.checking ? 'is-spinning' : undefined} />{updates.checking ? 'Checking…' : 'Check for updates'}</span>
                  {updates.version && <small className="settings-version">{updates.version}</small>}
                </button>}
            </>}
          </div>
        )}
      </div>
    </aside>
  )
}

// Always in the footer, so updates never hide behind Settings: it checks for a new release, and
// when one is out it turns accent with a dot and opens the New update card.
function UpdateIcon({ updates, onShowUpdate }: { updates: UpdateApi; onShowUpdate: () => void }) {
  const { update, progress, checking, version } = updates
  const busy = Boolean(progress) || checking
  const title = update
    ? `Knot ${update.version} is available`
    : checking ? 'Checking for updates…' : `${version ? `Knot ${version}. ` : ''}Check for updates`
  return (
    <button
      className={`icon-button update-icon ${update ? 'has-update' : ''} ${busy ? 'is-busy' : ''}`}
      onClick={update ? onShowUpdate : updates.checkNow}
      disabled={busy}
      title={title}
      aria-label={title}
    >
      <CircleArrowDown size={16} />
    </button>
  )
}

function SidebarLink({ collapsed, active, color, icon, label, count, onClick, ...rest }: { collapsed: boolean; active: boolean; color: string; icon: React.ReactNode; label: string; count: React.ReactNode; onClick: () => void; 'data-tour'?: string }) {
  return (
    <button {...rest} className={`sidebar-link ${active ? 'active' : ''}`} style={{ '--view-color': color } as React.CSSProperties} onClick={onClick} title={collapsed ? label : undefined} aria-current={active ? 'page' : undefined}>
      {icon}
      {!collapsed && <><span>{label}</span><span className="nav-count">{count || ''}</span></>}
    </button>
  )
}
