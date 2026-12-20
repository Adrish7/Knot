import { Calendar, Check, ChevronLeft, ListChecks, PanelRightOpen, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatDue, isOverdue } from '../format'
import { pageProgress } from '../page'
import { PageEditor, type PageEditorHandle } from './PageEditor'
import { PageGlyph } from './PageGlyph'
import { TagChips } from './Tags'
import type { PageLine, Task, TaskList } from '../types'

interface TaskPageProps {
  task: Task
  lists: TaskList[]
  backLabel: string // the view underneath, which Back returns to
  onBack: () => void
  onDetails: () => void
  onUpdate: (patch: Partial<Task>) => void
  onComplete: (completed: boolean) => void
}

// A task the user has made into a page: its title, how far along it is, then its tasks and notes
// written together like a note. It takes the place of the view it was opened from, which Back
// returns to. What is a subtask anywhere else is simply a task here: the page is what holds them.
export function TaskPage({ task, lists, backLabel, onBack, onDetails, onUpdate, onComplete }: TaskPageProps) {
  const editor = useRef<PageEditorHandle>(null)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const sheetRef = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const [activeKind, setActiveKind] = useState<PageLine['kind'] | null>(null)
  const list = lists.find((item) => item.id === task.listId)
  const accent = list ? { className: 'is-accented', style: { '--list-accent': list.color } as React.CSSProperties } : { className: '', style: undefined }
  const { total, done, ratio } = pageProgress(task)
  const allDone = total > 0 && done === total

  // Leaving the page (Back, Escape, another view) skips the title's blur, so a title left empty is
  // filled in when the page lets go of the task.
  const latest = useRef({ title: task.title, onUpdate })
  useEffect(() => { latest.current = { title: task.title, onUpdate } })
  useEffect(() => () => {
    if (!latest.current.title.trim()) latest.current.onUpdate({ title: 'Untitled page' })
  }, [task.id])

  // A page with nothing on it yet opens ready to write in. Otherwise the page itself takes focus, so
  // the keyboard scrolls it and Tab goes on into it.
  useEffect(() => {
    if (task.page.every((line) => line.text === '')) editor.current?.focusStart()
    else mainRef.current?.focus({ preventScroll: true })
    // Only when a page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id])

  return (
    <>
      <header className={`topbar task-page-bar ${accent.className}`} style={accent.style}>
        <button type="button" className="task-page-back" onClick={onBack} title={`Back to ${backLabel} (Esc)`}>
          <ChevronLeft size={17} /><span>{backLabel}</span>
        </button>
        <div className="topbar-actions">
          <button
            type="button"
            className={`topbar-button ${activeKind === 'subtask' ? 'is-on' : ''}`}
            aria-pressed={activeKind === 'subtask'}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => editor.current?.toggleSubtask()}
            title="Make the line a task, or add one at the end (⇧⌘L)"
          >
            <ListChecks size={14} /><span>Task</span>
          </button>
          <button
            type="button"
            className={`topbar-button ${task.completed || allDone ? 'is-on' : ''}`}
            aria-pressed={task.completed}
            onClick={() => onComplete(!task.completed)}
            title={task.completed ? 'Reopen this page' : 'Complete this page and move it to Completed'}
          >
            <Check size={14} /><span>{task.completed ? 'Completed' : 'Complete'}</span>
          </button>
          <button type="button" className="topbar-button" onClick={onDetails} title="List, dates, tags and time">
            <PanelRightOpen size={14} /><span>Details</span>
          </button>
        </div>
      </header>

      <main
        ref={mainRef}
        tabIndex={-1}
        className={`content-area focus-scroll task-page ${accent.className}`}
        style={accent.style}
        onMouseDown={(event) => {
          // A press in the empty space under the page carries on writing at its end.
          if (event.button !== 0 || (event.target !== event.currentTarget && event.target !== sheetRef.current)) return
          event.preventDefault()
          editor.current?.focusEnd()
        }}
      >
        <article className="task-page-sheet" ref={sheetRef}>
          <div className="task-page-head">
            <PageGlyph progress={ratio} done={task.completed} />
            <textarea
              ref={titleRef}
              className={`task-page-title ${task.completed ? 'is-done' : ''}`}
              value={task.title}
              rows={1}
              maxLength={500}
              aria-label="Page title"
              onChange={(event) => onUpdate({ title: event.target.value })}
              onBlur={(event) => onUpdate({ title: event.currentTarget.value.trim() || 'Untitled page' })}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  editor.current?.focusStart()
                }
                if (event.key === 'ArrowDown' && event.currentTarget.selectionStart === event.currentTarget.value.length) {
                  event.preventDefault()
                  editor.current?.focusStart()
                }
              }}
            />
          </div>
          <div className="task-meta task-page-meta">
            <span className="task-page-list">{list ? <><i style={{ background: list.color }} />{list.name}</> : 'Calendar only'}</span>
            {task.dueAt && <span className={isOverdue(task) ? 'overdue' : ''}><Calendar size={12} />{formatDue(task.dueAt)}</span>}
            <TagChips tagIds={task.tagIds} />
          </div>
          <div className={`task-page-progress ${total === 0 ? 'is-empty' : ''}`}>
            <span className="task-page-bar-track" role="progressbar" aria-label="Tasks done" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}><i style={{ transform: `scaleX(${ratio})` }} /></span>
            <span>{total === 0 ? 'No tasks yet' : `${done} of ${total} done`}</span>
          </div>

          <PageEditor
            ref={editor}
            variant="page"
            lines={task.page}
            onChange={(page) => onUpdate({ page })}
            placeholder="Write something, or type [] and a space for a task"
            hint="Type [] and a space for a task"
            label="Tasks and notes"
            onActiveKind={setActiveKind}
            onLeaveTop={() => {
              const title = titleRef.current
              if (!title) return
              title.focus()
              title.setSelectionRange(title.value.length, title.value.length)
            }}
          />
          <button type="button" className="page-add-subtask" onClick={() => editor.current?.addSubtask()}>
            <Plus size={15} />Add task
          </button>
        </article>
      </main>
    </>
  )
}
