# Knot design system

Replaced 2026-09-11. The previous world (warm cream ground, sage accent, rounded cards with soft halos, eyebrow labels, 10px meta text) is retired and is an anti-reference.

## Thesis

A native Mac tool where **color is wayfinding**. Every destination in the app owns one hue: it lives in its sidebar icon, its page title icon, its selection tint and its calendar mark, and nowhere else. The chrome is neutral so that these hues, and the user's own list colors, are the only color on screen. Nothing is a card; structure comes from type, hairlines and whitespace. The one exception is a page's row, which has a ground because it holds tasks of its own.

## Mode

Operate. Scanability and native expectations outrank expression. Brand lives in the color roles, the checkbox, the progress ring and the completion moment.

## Palette

Neutral ground, one accent, seven named view colors, a twelve-color list palette.

| Role | Light | Dark |
|---|---|---|
| Content ground `--bg` | `#ffffff` | `#232326` |
| Sidebar `--sidebar` | `rgba(243,243,245,.86)` over the page ground | `rgba(30,30,32,.84)` |
| Hover fill `--surface-2` | `rgba(0,0,0,.045)` | `rgba(255,255,255,.06)` |
| Text | `#1c1c1e` | `#f2f2f4` |
| Secondary text `--text-2` | `#6e6e73` | `#a6a6ad` |
| Hairline `--border` | `rgba(0,0,0,.09)` | `rgba(255,255,255,.09)` |
| Accent `--blue` | `#2e6ff2` | `#4b8bff` |
| All tasks | `#3b6ff0` | `#5b8dff` |
| Today | `#f0a218` | `#ffb52e` |
| Calendar | `#e8474b` | `#ff6b6b` |
| Starred | `#8b5cf6` | `#a78bfa` |
| Completed | `#2aa04f` | `#3fca6a` |
| Recently deleted | `#8e8e93` | `#98989f` |
| Stopwatch | `#0f9d8f` | `#2dd4bf` |
| Danger | `#e5484d` | `#ff6369` |

List palette (user-chosen, stored as hex): red `#e5484d`, orange `#f76b15`, amber `#e0a100`, green `#30a46c`, teal `#12a594`, cyan `#0c9cc4`, blue `#3b82f6`, indigo `#5b5bd6`, violet `#8e4ec6`, pink `#d6409f`, brown `#a07553`, slate `#64748b`.

Per-list theming stays sacred: any container scoped to one list gets `is-accented` and `--list-accent: <hex>`; the `--accent` / `--accent-soft` / `--accent-deep` trio re-derives automatically. New accent-colored UI uses `var(--accent)`, never a raw color.

## Type

One family: the system stack (`-apple-system, BlinkMacSystemFont, 'SF Pro Text'`). No display face. Fixed pixel scale:

- Page title 26px / 700 / -0.02em; a page's own title 32px / 700 / -0.025em
- Section and column headings 15px / 600
- Task title, sidebar rows, inputs 14px / 400 (sidebar selected 500)
- Notes and secondary rows 13px; a page's own lines 15px / 25px (in the panel 14px / 22px)
- Meta, counts, labels 12px / 500. Nothing below 12px except tabular counts at 11.5px.

## Shape and depth

Radii: 5px controls and checkboxes, 7px rows, 10px popovers and menus, 12px panels and dialogs. Hairlines at 1px. Shadows always carry offset and blur: `--shadow-sm: 0 1px 2px rgba(0,0,0,.06), 0 2px 8px rgba(0,0,0,.05)`; `--shadow-md: 0 12px 32px rgba(0,0,0,.16), 0 2px 6px rgba(0,0,0,.08)`. No halos, no blur-as-decoration. The window has no vibrancy and the sidebar no backdrop blur: the page is opaque, so neither ever showed, and both cost work even while Knot was in the background.

## Components

- **Sidebar**: 244px, traffic-light space, search field on top, view rows with colored icons, list rows with a progress ring in the list color and their pages under them, Completed and Recently deleted after a hairline, footer with "New list", an update button (a circled down arrow that checks for a release; accent with a dot when one is out, and a click opens the New update card) and a settings gear that opens a popover (appearance, open at login, connect to Claude, export and import, iPhone with its sync state at the right once syncing is set up, shortcuts, then "Check for updates" as a row with the installed version at its right; switches sit at the right edge, and below 1170px the popover floats 236px wide past the narrower sidebar). Collapsed rail at 76px keeps icons and rings. Views and lists scroll together between the search field and Time today, so the footer stays in reach in a short window.
- **Small windows**: the window goes down to 320 × 320. Below 880px wide the sidebar is always the 76px rail (no toggle) and the calendar's tray goes. Below 600px the pages tighten: 16px margins, a 22px page title, the title row's controls down to their icons (names in the tooltips), one board column to the view, task rows keep only star and delete on hover, and the calendar toolbar wraps. Popovers, the update card and dialogs shrink to fit, the notes giving way first.
- **New update**: whenever a newer release exists, a filled button reading "New update" sits at the top right of the window, in the title-bar strip above the page title, on every page and with the sidebar collapsed or not. It is the one filled control in the chrome and always the app blue (`--blue`, white label, 28px, 6px radius, `--shadow-sm`), never the list's colour, since it is about Knot. It drops in once when the release is found; nothing loops. A click opens a 332px card under it: "Knot 1.7.0 is available", "You have 1.6.3", the release notes (paragraphs and bullets from the GitHub release, GitHub's own "Full Changelog" line dropped), a plain line that Knot restarts (and that a running stopwatch keeps counting), then Later and Update and restart. While the update downloads, the button reads "Downloading 42%" and fills left to right, and the card shows a 4px bar. The sidebar's update icon and Settings' "Update to …" open the same card.
- **Page title**: colored view icon + 26px title. No eyebrow. Optional one-line subline (date, result count).
- **Task row**: 16px rounded-square checkbox, 14px title, 12px meta line, hover actions at the right (make a page, date, time, star, delete; 22px each), drop guide in accent. A task's notes never show on its row: a small mark in the meta line says it has some; its subtasks show under the title, tickable, with their dates.
- **Board**: columns of 320px with heading (ring, name, count) over a hairline; no card chrome.
- **List views**: a centered 760px column, no sheet.
- **Inspector**: right-edge 420px panel with hairline and shadow, title textarea, the task's notes and subtasks (the same editor as a page, smaller), "Add subtask" and "Make a page" under it, then label/value rows.
- **Pages** (since 2026-12-20): a task the user has made into a page. It stops being one thing to tick and stands for the things on it, so it is drawn differently wherever it appears and one click opens it. It is made on purpose, from the sheet button on a task's row, "Make a page" in its details, or ⇧Return (or the sheet button) in quick add; "Turn back into a task" in its details undoes that with everything kept. Its mark is a **sheet** with a folded corner in the list's colour that fills from the bottom as its tasks get done, the way a list's ring fills, and carries a tick once completed. Three places carry it:
  - **In a list or on the board**: the one row with a ground, a block at 11% of the list's colour (17% on hover, 10px radius), 20 × 24px sheet, 15px / 600 title, then "4 of 12 done" (unfolds its tasks), "Next: Tomorrow" and the usual meta. No checkbox; completing it is the first hover action. Folded, it still lists its tasks for today and any overdue ones. On views that mix lists it keeps its own list's colour.
  - **In the sidebar**: a 28px row under its list, 12 × 14px sheet, name, tasks left. A click opens it over its list. While a page is open its row is the marked one, not the view underneath. The rail shows the sheets alone.
  - **In the calendar**: the sheet before its name on chips and in place of the dot in the tray.
- **Page view**: a page takes the view's place under the sidebar; the view waits behind it, so Back finds its month, scroll and folds as they were. The title row holds Back (named for the view underneath; Esc), then "Task" (turns the line being written into a task, or adds one; ⇧⌘L; tinted while the caret is in a task), "Complete" (tinted once every task is done) and "Details" (the panel, over the page, without its own copy of the page). Under it a centred 760px column that rises in over 240ms: a 32 × 38px sheet and the title at 32px / 700, a 12px meta line (list dot and name, due, tags), a 4px progress bar with "4 of 12 done", then the page's lines indented to the title. "Add task" in accent follows the last line. What is a subtask elsewhere is called a task here.
- **Lines of a page** (the same editor in the panel, for any task's notes and subtasks): a line is text or a subtask (16px checkbox, struck through when done, a delete × on hover). Return makes a new line of the same kind, Return on an empty subtask goes back to text, Delete at the start of a subtask makes it text, `[] ` turns a line into a subtask, ⌘Return ticks, ⌘Z undoes across lines, pasted `- [ ]` lines become subtasks. Hovering a line shows a grip in the gutter to its left; dragging it dims the line, an accent rule (the same drop guide as task rows) marks where it lands, the page scrolls near its edges, Esc cancels, and the move is one undo step. The subtasks are the task's subtasks everywhere; the text stays on the page. Selection stays within one line.
- **Subtask dates**: a subtask can have a day of its own (a plain day, no time). It sits at the right end of its line at 12px (Today in the Today hue, past and undone in danger); without one, a calendar button shows there on hover or while the line is being written. Rows show it after the subtask's words. A task with a subtask for today is on the Today page. In the calendar it is a chip at 8% of the list's colour with a 9px checkbox for a dot: tick it, drag it to another day, drop it on the tray to clear it, click it to open its task; day view names the task at its right.
- **Dialogs**: 420px, 12px radius, title 17px, primary blue and secondary grey buttons.
- **Toast**: dark pill at bottom center.
- **iPhone dialog**: 500px, a QR code (always black on white, so cameras read it in dark mode) beside three numbered steps, one line saying the code gives access to the tasks, the sync state at the left of the buttons.
- **Phone app** (`phone/`, `phone/phone.css`): the same palette, glyphs, sheet and rings as the Mac, laid out for a hand: 17px text, 44px targets, one column, 16px margins, hairlines inset to the text. Four tabs at the bottom, each in its view's hue when chosen: Today, Calendar, Lists, Stopwatch. A blue 54px + sits above them and opens a sheet with the title, the day and the list, which stays up for the next task. A task opens as a screen that slides in from the right; its notes and subtasks come first, then label/value rows using the phone's own pickers. The stopwatch is digits only, without the ink. A note above the tabs shows when it is offline; nothing shows when it is in sync.
- **Tags**: labels that cut across lists (Productive, Break, Relaxing to start), drawn as a 6px dot in the tag's colour plus its name in the meta line. Picked from a popover that filters, creates, renames and recolours. Exactly one tag is the break tag: its time counts as a break, the same as the gaps between sessions, so it stays out of every working-time total and joins the gaps on the sessions band as a thin line.
- **Stopwatch face**: the one place with real depth. A round basin of still water on the page ground, seen from above, with the readout resting on its calm centre. Time falls into it as ink: once a second a drop of the task's colour lands on the rim at the second's position (12 o'clock is :00) and blooms, and a slow inward spiral draws each bloom back and in as it ages, so the last half minute reads as a comet of ink curling round the rim. Light mode is ink in water on porcelain (`#f7f7f9`; the dye is absorbed Beer–Lambert style so dense ink stays saturated rather than going grey); dark mode is luminous dye in black water (`#18181b`, additive with a soft bloom). A hairline rim with a shallow inner shadow frames it. A 1.5px arc on the rim fills clockwise with the minute within the hour; finished hours sit as small dots in a row at 6 o'clock. Paused water keeps its ink, greyed; the idle basin is clear water. The pointer trails a little ink that fades. While another app is in front (or the window is hidden) the water holds still and the readout's digits keep rolling; on return the trail is drawn as it stands by then. The water is drawn in type and not simulated (since 1.7.0): the last half minute's drops, where they have drifted to, are summed onto a grid of character cells (about sixty across, finer on the full-screen face) and each cell shows a glyph from a density ramp, a faint field of `·` for clear water and `· ∙ • + * ✢ ✳ ✶ ✻ ✽` as the ink thickens, with cells near a step flickering between neighbours a few times a second. It is Canvas 2D (`src/components/ink/ascii.ts`), at about 30 fps while a drop lands and much slower in between; if the canvas can't draw, the basin falls back to a still disc.
- **Full-screen stopwatch**: "Full screen" (a quiet text button with an expand icon at the right of the Stopwatch page's title row, or F) puts the window into macOS full screen and shows only the face on the page ground, as large as the screen's height allows (`100vh − 156px`), with the readout scaled to it (digits 16% of the face, title and list in proportion). Under it, in the margin, the bar holds the primary button in the face colour (Pause, Resume or Start) and "Exit full screen" with an `esc` key cap. While the stopwatch runs and the pointer rests for 2.5 s, the bar and the cursor fade out; paused, they stay. Space starts and pauses, Esc or F leaves, and leaving the window's full screen any other way (green button, ⌃⌘F) leaves this too. No break offer, sidebar or update button there.
- **Break offer**: after 50 minutes of work without a break (a gap of 5 minutes or more, or a break-tagged task), one plain line under the Stopwatch page's controls: "52 min without a break." with "Take a 5 min break" in accent, which pauses, and "Keep going", which hides the line for 25 minutes. While the break lasts it reads "On a break since 3:10 PM." with Resume.

## Motion

Two authored moments: completing a task (check pop, strike, row collapse) and the stopwatch basin (a drop and a ripple each second; at the minute a vortex turns the water a quarter turn and folds the trail into it; at the hour a wave runs in from the rim; starting splashes outward from the centre; pausing stills and greys the water in about 600ms; reset drains it in a swirl; the pointer stirs the water anywhere on the face and a press splashes; a task switch floats the new colour in; digits turn on drums). The basin only animates while something moves: idle and paused water settles within a couple of seconds and the frame loop stops. Everything else is 150–220ms state feedback with `cubic-bezier(.2,.8,.2,1)`. Reduced motion collapses all to 1ms and leaves the basin still with one drop at the current second.
