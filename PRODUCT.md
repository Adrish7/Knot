# Knot

Personal task manager for macOS. Electron + React + TypeScript, packaged as `/Applications/Knot.app` and released as a DMG on GitHub Releases.

## Users

- Single user on a Mac laptop, throughout the working day. Morning planning, quick captures during the day, evening tidy-up. Light and dark environments both real.
- Job: keep a small number of lists honest, decide what today holds, and plan work onto calendar days without ceremony.

## Purpose and position

- An upgraded Google Tasks: familiar list-and-checkbox workflow with a calmer board layout and a planning calendar.
- Distinct mechanism: **focus days.** A task can be planned onto one or more calendar days independent of its due date, with a per-day outcome (done or missed) and per-day ordering. The calendar is where the week is arranged.

## Capabilities (keep every one)

- Lists: create, rename, delete, reorder (drag on the board), color per list.
- Views: All tasks (board of list columns), Today, Calendar (month, week, day, year; task tray; drag to plan; Shift-click to select several chips and drag them together; ⌥-drag copies as new, separate tasks), Starred, per-list, Completed, Recently deleted, search.
- Tasks: create (inline quick add, ⌘N), edit title in place (double-click), notes and subtasks written together line by line, like a note, in the panel (the subtasks show and tick under the task in every view, the notes stay in its details; any line drags to a new place by the grip beside it), a date per subtask (puts the task on Today; in the calendar it ticks, drags to another day, or is cleared by dropping it on the tray), pages (a task made into a page on purpose: drawn as a block with its progress, listed under its list in the sidebar, opened as a full page in one click from any view, and turned back into a task at any time), due date/time, focus days, reminder, recurrence, time spent (hours and minutes logged from any row, chip or the panel, shown next to the task, with today's total across all tasks at the foot of the sidebar), a stopwatch per task (Stopwatch page: start, pause, resume, reset, adjust; one runs at a time; sessions are kept per day and drawn on a day timeline; an open stopwatch not tied to a task can be moved onto one; the calendar shows each day's total and, in day view, a per-task breakdown; a day runs from 6 AM to 6 AM, so late-night work counts toward the evening before; the Stopwatch page's Today list keeps the order tasks were added in, can be dragged into any order, and can mark a task done for the day, the same mark as the calendar chip's; a full-screen mode shows only the face, filling the screen), tags (Productive, Break, Relaxing and your own; break-tagged time counts as a break, like the gaps between sessions), star, complete with animation, delete to trash, restore, purge, reorder by drag, move between lists.
- Sorting: manual, due date, starred first.
- Theme: light, dark, follow system.
- Native: macOS notifications, Dock badge, open at login, JSON persistence with backup, single instance, wake-to-front, export and import, daily backups, and a "New update" button at the top right of the window whenever GitHub has a newer release (shows the version and release notes; "Update and restart" downloads the DMG, replaces the app, restarts).
- Shortcuts: ⌘K search, ⌘N new task, Esc closes layers. ⇧Return in quick add adds a page. Where notes are written, ⇧⌘L makes a line a subtask, ⌘Return ticks it, ⌘Z undoes. On the Stopwatch page, F opens full screen; there, Space starts and pauses and Esc or F leaves.

- Sanctuary (added 2026-10-16, to help with procrastination and burnout without turning Knot into a game): a tree-hollow page whose figures are derived from the work already tracked. Lanterns (one per 45 minutes of focus today, reset at 6 AM), Growth (lifetime focus hours, never decreases) and Glimmers (one per 10 minutes, spent on keepsakes) all come from stopwatch time on non-break tasks. Clicking a buddy makes it hop and say one plain line (today's time, the next lantern, hours to the next stage, the jar). Hearth, the buddy, shows today's lanterns and the long run; Cinder, the focus companion, stands by the stopwatch, offers a break after 50 unbroken minutes and rests on breaks. A What's new tour explains it once after updating.

## Constraints

- Functionality and state logic are frozen; UI files are the redesign surface.
- No external network in the renderer: CSP is `default-src 'self'`. Fonts must be system or bundled; nothing loads from the web. The only request is the main process's update check against the GitHub Releases API.
- Persisted data shape is versioned (`version: 1`) and normalized on load; list colors are stored as hex, so any palette change must keep older hex values rendering.
- Copy stays plain and utilitarian. No slogans, no greetings, no poetic microcopy. The Sanctuary page is the one place with names of creatures and objects, but its copy is still counts and plain descriptions.
- The dev Electron instance must not be launched for verification (it adds a second Dock icon). Verify with the web build in headless Chrome.

## Platform

`web` renderer inside a native macOS shell. Native window chrome: hidden inset title bar with traffic lights at the top left of the sidebar, window vibrancy behind the sidebar.

## Voice

Short, concrete, present tense. Controls name their action ("Delete list", "Reopen", "Empty now"). Counts instead of encouragement.

_Facts above are taken from the codebase and README, confirmed by the redesign brief of 2026-09-11 (inferred where the brief was silent)._
