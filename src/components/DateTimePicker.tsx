import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { dateKey, formatDayKey, formatDue, parseDateKey, sameDay, todayDate, todayKey } from '../format'

interface DateTimePickerProps {
  value: string | null
  placeholder: string
  onChange: (iso: string | null) => void
  iconTrigger?: boolean
}

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const monthYear = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })

function monthStart(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

function shiftMonth(date: Date, months: number) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1)
}

// Anchors the popover under its field (or above it when there is no room), asks to close on an
// outside press or Escape, and keeps it attached while anything else scrolls. It re-anchors
// whenever `layoutKey` changes, for content that resizes the popover. `align` picks which edge of
// the field the popover lines up with when there is room.
export function usePopover(open: boolean, onDismiss: (reason: 'outside' | 'escape' | 'away') => void, layoutKey?: unknown, align: 'start' | 'end' = 'end') {
  const fieldRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [coords, setCoords] = useState({ top: 0, left: 0 })
  // The listeners below are bound once per opening, so they read the latest callback here.
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss

  const reposition = () => {
    const field = fieldRef.current
    const popover = popoverRef.current
    if (!field || !popover) return
    const rect = field.getBoundingClientRect()
    const preferred = align === 'start' ? rect.left : rect.right - popover.offsetWidth
    const left = Math.max(12, Math.min(preferred, window.innerWidth - popover.offsetWidth - 12))
    let top = rect.bottom + 8
    if (top + popover.offsetHeight > window.innerHeight - 12) top = Math.max(12, rect.top - popover.offsetHeight - 8)
    setCoords({ top, left })
  }

  useLayoutEffect(() => {
    if (open) reposition()
  }, [open, layoutKey])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (popoverRef.current?.contains(target) || fieldRef.current?.contains(target)) return
      dismissRef.current('outside')
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        dismissRef.current('escape')
      }
    }
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && popoverRef.current?.contains(event.target)) return
      reposition()
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  // The popover lives outside the view it came from, so it has to be let go of when that view is put
  // away (a page opened over it) as well as when its field is gone.
  const openRef = useRef(open)
  openRef.current = open
  useLayoutEffect(() => () => { if (openRef.current) dismissRef.current('away') }, [])

  return { fieldRef, popoverRef, coords }
}

// The popovers are portaled, but React still bubbles their events to the task row they came
// from, where a click would open the task.
const stopBubbling = (event: React.SyntheticEvent) => event.stopPropagation()

function MonthGrid({ viewMonth, onViewMonth, isSelected, onPick }: { viewMonth: Date; onViewMonth: (month: Date) => void; isSelected: (day: Date) => boolean; onPick: (day: Date) => void }) {
  const firstWeekday = (viewMonth.getDay() + 6) % 7
  const daysInMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0).getDate()
  const cellCount = Math.ceil((firstWeekday + daysInMonth) / 7) * 7
  const cells = Array.from({ length: cellCount }, (_, index) => new Date(viewMonth.getFullYear(), viewMonth.getMonth(), index - firstWeekday + 1))
  const today = todayDate()

  return (
    <>
      <div className="date-popover-head">
        <span>{monthYear.format(viewMonth)}</span>
        <div>
          <button type="button" aria-label="Previous month" onClick={() => onViewMonth(shiftMonth(viewMonth, -1))}><ChevronLeft size={15} /></button>
          <button type="button" aria-label="Next month" onClick={() => onViewMonth(shiftMonth(viewMonth, 1))}><ChevronRight size={15} /></button>
        </div>
      </div>
      <div className="date-grid">
        {WEEKDAYS.map((label) => <span key={label} className="date-weekday">{label}</span>)}
        {cells.map((day) => (
          <button
            type="button"
            key={day.toISOString()}
            className={`date-cell ${day.getMonth() !== viewMonth.getMonth() ? 'is-outside' : ''} ${sameDay(day, today) ? 'is-today' : ''} ${isSelected(day) ? 'is-selected' : ''}`}
            onClick={() => onPick(day)}
          >
            {day.getDate()}
          </button>
        ))}
      </div>
    </>
  )
}

export function FocusDayPicker({ dates, onChange }: { dates: string[]; onChange: (dates: string[]) => void }) {
  const [open, setOpen] = useState(false)
  const [viewMonth, setViewMonth] = useState(() => monthStart(todayDate()))
  const { fieldRef, popoverRef, coords } = usePopover(open, () => setOpen(false), viewMonth)

  const openPicker = () => {
    setViewMonth(monthStart(todayDate()))
    setOpen(true)
  }

  const toggleDay = (day: Date) => {
    const key = dateKey(day)
    onChange(dates.includes(key) ? dates.filter((item) => item !== key) : [...dates, key].sort())
  }

  return (
    <div className="picker-field" ref={fieldRef}>
      <button type="button" className={`picker-trigger ${open ? 'is-open' : ''}`} onClick={() => (open ? setOpen(false) : openPicker())}>
        Add a day
      </button>
      {open && createPortal(
        <div className="date-popover" ref={popoverRef} role="dialog" aria-label="Choose focus days" style={coords} onClick={stopBubbling} onMouseDown={stopBubbling} onDoubleClick={stopBubbling}>
          <MonthGrid viewMonth={viewMonth} onViewMonth={setViewMonth} isSelected={(day) => dates.includes(dateKey(day))} onPick={toggleDay} />
          <div className="date-popover-foot">
            <div className="date-shortcuts">
              <button type="button" onClick={() => toggleDay(todayDate())}>Today</button>
              <button type="button" onClick={() => { const tomorrow = todayDate(); tomorrow.setDate(tomorrow.getDate() + 1); toggleDay(tomorrow) }}>Tomorrow</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

// A subtask's own day, at the end of its line: the day once it has one, otherwise a calendar button
// that shows while the line is hovered or written. Picking a day closes it.
export function DayPicker({ value, done, label, onChange }: { value: string | null; done: boolean; label: string; onChange: (day: string | null) => void }) {
  const [open, setOpen] = useState(false)
  const [viewMonth, setViewMonth] = useState(() => monthStart(todayDate()))
  const { fieldRef, popoverRef, coords } = usePopover(open, () => setOpen(false), viewMonth)
  const today = todayKey()

  const pick = (day: Date | null) => {
    onChange(day && dateKey(day))
    setOpen(false)
  }
  const daysAhead = (days: number) => {
    const day = todayDate()
    day.setDate(day.getDate() + days)
    return day
  }

  return (
    <div className={`line-date ${open ? 'is-open' : ''}`} ref={fieldRef}>
      <button
        type="button"
        className={`line-date-button ${value ? 'has-value' : ''} ${!done && value === today ? 'is-today' : ''} ${!done && value && value < today ? 'overdue' : ''}`}
        aria-label={value ? `${label}: ${formatDayKey(value)}. Change the date` : `Add a date to ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={value ? 'Change date' : 'Add a date'}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          setViewMonth(monthStart(value ? parseDateKey(value) : todayDate()))
          setOpen(!open)
        }}
      >
        {value ? formatDayKey(value) : <CalendarDays size={14} />}
      </button>
      {open && createPortal(
        <div className="date-popover" ref={popoverRef} role="dialog" aria-label="Choose a date" style={coords} onClick={stopBubbling} onDoubleClick={stopBubbling} onMouseDown={(event) => { event.stopPropagation(); event.preventDefault() /* the caret stays in the line */ }}>
          <MonthGrid viewMonth={viewMonth} onViewMonth={setViewMonth} isSelected={(day) => value === dateKey(day)} onPick={pick} />
          <div className="date-popover-foot">
            <div className="date-shortcuts">
              <button type="button" onClick={() => pick(daysAhead(0))}>Today</button>
              <button type="button" onClick={() => pick(daysAhead(1))}>Tomorrow</button>
              {value && <button type="button" onClick={() => pick(null)}>Clear</button>}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

export function DateTimePicker({ value, placeholder, onChange, iconTrigger }: DateTimePickerProps) {
  const [open, setOpen] = useState(false)
  const [viewMonth, setViewMonth] = useState(() => monthStart(todayDate()))
  const { fieldRef, popoverRef, coords } = usePopover(open, () => setOpen(false), viewMonth)
  const selected = value ? new Date(value) : null

  const openPicker = () => {
    setViewMonth(monthStart(selected ?? todayDate()))
    setOpen(true)
  }

  const clear = () => {
    onChange(null)
    setOpen(false)
  }

  const commitDay = (day: Date) => {
    const next = new Date(day)
    if (selected) next.setHours(selected.getHours(), selected.getMinutes(), 0, 0)
    else next.setHours(8, 0, 0, 0)
    onChange(next.toISOString())
  }

  const commitTime = (input: string) => {
    if (!input) return
    const [hours, minutes] = input.split(':').map(Number)
    const next = selected ? new Date(selected) : new Date()
    next.setHours(hours, minutes, 0, 0)
    onChange(next.toISOString())
  }

  const timeValue = selected
    ? `${String(selected.getHours()).padStart(2, '0')}:${String(selected.getMinutes()).padStart(2, '0')}`
    : '08:00'

  return (
    <div className={`picker-field ${iconTrigger ? 'is-icon-field' : ''}`} ref={fieldRef}>
      {iconTrigger ? (
        <button
          type="button"
          className={`task-date-button ${value ? 'has-value' : ''} ${open ? 'is-open' : ''}`}
          aria-label={value ? `Due ${formatDue(value)} — change date` : placeholder}
          title={value ? formatDue(value) : placeholder}
          onClick={(event) => { event.stopPropagation(); open ? setOpen(false) : openPicker() }}
        >
          <CalendarDays size={15} />
        </button>
      ) : (
        <button type="button" className={`picker-trigger ${value ? 'has-value' : ''} ${open ? 'is-open' : ''}`} onClick={() => (open ? setOpen(false) : openPicker())}>
          {value ? formatDue(value) : placeholder}
        </button>
      )}
      {value && !iconTrigger && (
        <button type="button" className="picker-clear" aria-label="Clear date" onClick={clear}>
          <X size={12} />
        </button>
      )}
      {open && createPortal(
        <div className="date-popover" ref={popoverRef} role="dialog" aria-label="Choose date and time" style={coords} onClick={stopBubbling} onMouseDown={stopBubbling} onDoubleClick={stopBubbling}>
          <MonthGrid viewMonth={viewMonth} onViewMonth={setViewMonth} isSelected={(day) => Boolean(selected && sameDay(day, selected))} onPick={commitDay} />
          <div className="date-popover-foot">
            <div className="date-shortcuts">
              {iconTrigger && value && <button type="button" onClick={clear}>Clear</button>}
            </div>
            <label className="time-field">
              <input type="time" value={timeValue} onChange={(event) => commitTime(event.target.value)} aria-label="Time" />
            </label>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
