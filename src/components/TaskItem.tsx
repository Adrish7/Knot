import { Bell, Calendar, CalendarDays, Check, ChevronDown, ChevronRight, FilePlus2, FileText, GripVertical, ListTree, Repeat2, Star, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatDayKey, formatDue, isOverdue, isToday, todayKey } from '../format'
import { currentSubtasks, hasNotes, subtasksOf, upcomingSubtask } from '../page'
import { DateTimePicker } from './DateTimePicker'
import { PageGlyph } from './PageGlyph'
import { TagChips } from './Tags'
import { TimeSpentPicker } from './TimeSpentPicker'
import { hasTime } from '../time'
import type { Task } from '../types'

export type DropEdge = 'before' | 'after'

interface TaskItemProps {
  task: Task
  compact?: boolean
  listName?: string
  listColor?: string // on views that mix lists, so a page keeps its list's colour
  onOpen: (taskId: string) => void // a task's details, or a page itself
  onMakePage?: (taskId: string) => void
  onComplete: (taskId: string, completed: boolean) => void
  onToggleSubtask: (taskId: string, subtaskId: string) => void
  onStar: (taskId: string) => void
  onDelete: (taskId: string) => void
  onSetDue?: (taskId: string, dueAt: string | null) => void
  onSetTimeSpent?: (taskId: string, seconds: number) => void
  onStopwatch?: (taskId: string) => void
  onRename?: (taskId: string, title: string) => void
  onDragStart?: (event: React.DragEvent, taskId: string) => void
  onDragEnd?: () => void
  dropEdge?: DropEdge | null
}

export function TaskItem({ task, compact, listName, listColor, onOpen, onMakePage, onComplete, onToggleSubtask, onStar, onDelete, onSetDue, onSetTimeSpent, onStopwatch, onRename, onDragStart, onDragEnd, dropEdge }: TaskItemProps) {
  // Notes never show here, only subtasks: under a task they are listed, while a page keeps them to
  // itself and says how many are done until it is unfolded.
  const subtasks = subtasksOf(task)
  const subtaskCount = subtasks.length
  const doneCount = subtasks.filter((subtask) => subtask.completed).length
  const [editingTitle, setEditingTitle] = useState(false)
  const [draftTitle, setDraftTitle] = useState('')
  const [dragging, setDragging] = useState(false)
  const [suppressDrag, setSuppressDrag] = useState(false)
  const isPage = task.isPage
  const [foldChoice, setFoldChoice] = useState<boolean | null>(null)
  const subtasksOpen = foldChoice ?? !isPage
  // Folded, a page still lists what it has for today.
  // One ticked there stays listed while the row is up, so a slip can be taken back.
  const [tickedHere, setTickedHere] = useState<string[]>([])
  const foldedSubtasks = () => {
    const current = currentSubtasks(task)
    return subtasks.filter((subtask) => current.some((item) => item.id === subtask.id) || tickedHere.includes(subtask.id))
  }
  const shownSubtasks = subtasksOpen ? subtasks : isPage && !task.completed ? foldedSubtasks() : []
  const upcoming = isPage && !task.completed ? upcomingSubtask(task) : undefined
  // Ticking a task animates in place (check pop, strike-through, row collapse) before the
  // state change removes the row. 'checking' plays the tick; 'vanishing' collapses the row.
  const [completePhase, setCompletePhase] = useState<'idle' | 'checking' | 'vanishing'>('idle')
  const [rowHeight, setRowHeight] = useState(0)
  const completeTimers = useRef<number[]>([])
  const rowRef = useRef<HTMLElement>(null)

  // A row that goes away mid-tick (a page opened, another view) finishes the tick at once.
  const finishNow = useRef<(() => void) | null>(null)
  useEffect(() => { finishNow.current = completePhase === 'idle' ? null : () => onComplete(task.id, true) })
  useEffect(() => {
    setCompletePhase('idle')
    return () => {
      completeTimers.current.forEach(clearTimeout)
      finishNow.current?.()
      finishNow.current = null
    }
  }, [])

  const cancelComplete = () => {
    completeTimers.current.forEach(clearTimeout)
    completeTimers.current = []
    finishNow.current = null
    setCompletePhase('idle')
  }

  const toggleComplete = () => {
    if (task.completed) return onComplete(task.id, false)
    if (completePhase !== 'idle') {
      // Second click while animating: cancel before the change lands.
      cancelComplete()
      return
    }
    setRowHeight(rowRef.current?.offsetHeight ?? 0)
    setCompletePhase('checking')
    completeTimers.current = [
      window.setTimeout(() => setCompletePhase('vanishing'), 480),
      window.setTimeout(() => {
        finishNow.current = null
        setCompletePhase('idle')
        onComplete(task.id, true)
      }, 760),
    ]
  }

  const beginTitleEdit = (event: React.MouseEvent) => {
    if (!onRename || isPage) return // a page opens on the first click and is renamed there
    event.preventDefault()
    event.stopPropagation()
    setDraftTitle(task.title)
    setEditingTitle(true)
  }

  const finishTitleEdit = () => {
    const title = draftTitle.trim()
    setEditingTitle(false)
    if (title && title !== task.title) onRename?.(task.id, title)
  }

  const completeLabel = task.completed ? 'Mark incomplete' : completePhase !== 'idle' ? 'Cancel completing' : 'Mark complete'
  const draggable = Boolean(onDragStart) && !task.completed && !editingTitle && !suppressDrag && completePhase === 'idle'

  const inside = isPage ? 'tasks' : 'subtasks'
  const foldButton = (
    <button
      className="subtask-toggle"
      aria-expanded={subtasksOpen}
      aria-label={`${subtasksOpen ? 'Hide' : 'Show'} ${inside} ${isPage ? 'on' : 'for'} ${task.title}`}
      title={subtasksOpen ? `Hide ${inside}` : `Show ${inside}`}
      onClick={(event) => { event.stopPropagation(); setFoldChoice(!subtasksOpen) }}
    >
      {isPage ? `${doneCount} of ${subtaskCount} done` : <><ListTree size={12} />{doneCount}/{subtaskCount}</>}
      {subtasksOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
    </button>
  )

  return (
    <article
      ref={rowRef}
      className={`task-item ${isPage ? 'is-page' : ''} ${isPage && listColor ? 'is-accented' : ''} ${task.completed ? 'is-completed' : ''} ${completePhase !== 'idle' ? 'is-completing' : ''} ${completePhase === 'vanishing' ? 'is-vanishing' : ''} ${compact ? 'is-compact' : ''} ${draggable ? 'is-draggable' : ''} ${dragging ? 'is-dragging' : ''} ${dropEdge ? `drop-${dropEdge}` : ''}`}
      style={{
        ...(completePhase !== 'idle' && { '--row-h': `${rowHeight}px` }),
        ...(isPage && listColor && { '--list-accent': listColor }),
      } as React.CSSProperties}
      data-task-id={task.id}
      draggable={draggable}
      onMouseDownCapture={(event) => {
        // A press on a control must never start a row drag: the drag would swallow the click.
        setSuppressDrag(event.target instanceof Element && Boolean(event.target.closest('button, input, textarea, select')))
      }}
      onClick={(event) => {
        if (editingTitle || dragging || completePhase !== 'idle') return
        if (event.target instanceof Element && event.target.closest('button, input, textarea, select')) return
        onOpen(task.id)
      }}
      onDragStart={(event) => {
        setDragging(true)
        onDragStart?.(event, task.id)
      }}
      onDragEnd={() => {
        setDragging(false)
        onDragEnd?.()
      }}
    >
      <GripVertical size={14} className="drag-handle" />
      {isPage ? <PageGlyph progress={subtaskCount === 0 ? 0 : doneCount / subtaskCount} done={task.completed || completePhase !== 'idle'} /> : (
        <button className="task-check" onClick={(event) => { event.stopPropagation(); toggleComplete() }} aria-label={completeLabel}>
          <span>{(task.completed || completePhase !== 'idle') && <Check size={13} strokeWidth={3} />}</span>
        </button>
      )}
      <div className="task-content">
        <div
          className="task-body"
          role="button"
          tabIndex={0}
          aria-label={isPage ? `Open the page ${task.title}` : undefined}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              onOpen(task.id)
            }
          }}
        >
          {editingTitle ? (
            <input
              className="task-title-input"
              value={draftTitle}
              maxLength={500}
              autoFocus
              aria-label="Task title"
              onFocus={(event) => event.currentTarget.select()}
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onChange={(event) => setDraftTitle(event.target.value)}
              onBlur={finishTitleEdit}
              onKeyDown={(event) => {
                event.stopPropagation()
                if (event.key === 'Enter') {
                  event.preventDefault()
                  finishTitleEdit()
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setEditingTitle(false)
                }
              }}
            />
          ) : (
            <span className="task-title" onDoubleClick={beginTitleEdit} title={isPage ? 'Open page' : onRename ? 'Double-click to edit' : undefined}>{task.title}</span>
          )}
          <span className="task-meta">
            {isPage && (subtaskCount > 0 ? foldButton : <span>{hasNotes(task) ? 'Notes' : 'Empty page'}</span>)}
            {upcoming && <span title={upcoming.text}>Next: {formatDayKey(upcoming.date)}</span>}
            {task.dueAt && <span className={isOverdue(task) ? 'overdue' : isToday(task.dueAt) ? 'is-due-today' : ''}><Calendar size={12} />{formatDue(task.dueAt)}</span>}
            {!task.completed && task.focusDates.length > 0 && (
              <span className="is-focus" title={task.focusDates.length === 1 ? 'Planned day' : `${task.focusDates.length} planned days`}>
                <CalendarDays size={12} />
                {formatDayKey(task.focusDates.find((day) => day >= todayKey()) ?? task.focusDates[task.focusDates.length - 1])}
                {task.focusDates.length > 1 && ` +${task.focusDates.length - 1}`}
              </span>
            )}
            {task.reminderAt && <span title="Reminder set"><Bell size={12} /></span>}
            {hasTime(task.time) && onSetTimeSpent && <TimeSpentPicker variant="meta" track={task.time} taskTitle={task.title} onChange={(minutes) => onSetTimeSpent(task.id, minutes)} onStopwatch={onStopwatch ? () => onStopwatch(task.id) : undefined} />}
            {task.recurrence !== 'none' && <span title={`Repeats ${task.recurrence}`}><Repeat2 size={12} />{task.recurrence}</span>}
            {!isPage && hasNotes(task) && <span title="Has notes"><FileText size={12} /></span>}
            {!isPage && subtaskCount > 0 && foldButton}
            <TagChips tagIds={task.tagIds} />
            {listName && <span className="task-list-label">{listName}</span>}
          </span>
        </div>
        {shownSubtasks.length > 0 && (
          <div className="inline-subtasks" aria-label={`${isPage ? 'Tasks on' : 'Subtasks for'} ${task.title}`}>
            {shownSubtasks.map((subtask) => (
              <button
                className={`inline-subtask ${subtask.completed ? 'is-done' : ''}`}
                key={subtask.id}
                aria-pressed={subtask.completed}
                onClick={(event) => {
                  event.stopPropagation()
                  if (isPage && !tickedHere.includes(subtask.id)) setTickedHere([...tickedHere, subtask.id])
                  onToggleSubtask(task.id, subtask.id)
                }}
              >
                <span className="inline-subtask-check">{subtask.completed && <Check size={9} strokeWidth={3} />}</span>
                <span>{subtask.text}{' '}{subtask.date && !subtask.completed && <small className={subtask.date < todayKey() ? 'overdue' : subtask.date === todayKey() ? 'is-today' : ''}>{formatDayKey(subtask.date)}</small>}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="task-actions">
        {isPage ? (
          <button className="complete-button" onClick={(event) => { event.stopPropagation(); toggleComplete() }} aria-label={`${completeLabel}: ${task.title}`} title={completeLabel}><Check size={15} /></button>
        ) : onMakePage && !task.completed && (
          <button className="page-button" onClick={(event) => { event.stopPropagation(); onMakePage(task.id) }} aria-label={`Make ${task.title} a page`} title="Make a page"><FilePlus2 size={15} /></button>
        )}
        {onSetDue && !task.completed && (
          <DateTimePicker iconTrigger value={task.dueAt} placeholder="Set a due date" onChange={(dueAt) => onSetDue(task.id, dueAt)} />
        )}
        {onSetTimeSpent && !isPage && (
          <TimeSpentPicker variant="icon" track={task.time} taskTitle={task.title} onChange={(minutes) => onSetTimeSpent(task.id, minutes)} onStopwatch={onStopwatch ? () => onStopwatch(task.id) : undefined} />
        )}
        <button className={`star-button ${task.starred ? 'is-starred' : ''}`} onClick={(event) => { event.stopPropagation(); onStar(task.id) }} aria-label={task.starred ? 'Remove star' : 'Star task'} title={task.starred ? 'Remove star' : 'Star'}>
          <Star size={15} fill={task.starred ? 'currentColor' : 'none'} />
        </button>
        <button className="delete-button" onClick={(event) => { event.stopPropagation(); cancelComplete(); onDelete(task.id) }} aria-label={`Delete ${task.title}`} title="Delete">
          <Trash2 size={15} />
        </button>
      </div>
    </article>
  )
}
