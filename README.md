![Tasks being dragged around Knot's week calendar](docs/calendar-drag.gif)

# Knot

Knot is a calm, native-feeling task manager for macOS. Lists, a Today view, a calendar, starred tasks, reminders, recurring tasks, and a stopwatch for tracking your time, all stored locally on your Mac.

## Download

**[Download Knot 1.8.1 for Mac (Apple Silicon)](https://github.com/Adrish7/Knot/releases/latest/download/Knot-mac-arm64.dmg)**

Latest version: **1.8.1**, released November 17, 2026 ([what's new](https://github.com/Adrish7/Knot/releases/tag/v1.8.1), [all releases](https://github.com/Adrish7/Knot/releases)). The link always downloads the newest release.

Requirements: an Apple Silicon Mac (M1 or later) running macOS 12 or newer. Intel Macs are not supported.

1. Download the `.dmg` from the link above and open it.
2. Drag **Knot** into **Applications**, then eject the disk image. Don't run Knot from inside the disk image.
3. Open Knot from Applications or Spotlight.

### First launch

Knot is not signed with an Apple developer certificate, so macOS blocks it the first time. This only happens once.

1. Open Knot. macOS will say it cannot verify the app. Click **Done**.
2. Open **System Settings > Privacy & Security** and scroll down to the **Security** section.
3. Next to the message about Knot, click **Open Anyway**, then confirm.

Downloads of v1.3.0 and earlier could show "Knot is damaged and can't be opened" instead. Download the latest version, or run this once in Terminal and open Knot again:

```bash
xattr -dr com.apple.quarantine /Applications/Knot.app
```

### Updating

Knot 1.4.0 and later check for a new release when they open, every few hours, and when you switch back to Knot. From 1.7.0, when one is out a blue **New update** button appears at the top right of the window, on every page. Click it to see what's in the new version, then click **Update and restart**: Knot downloads it, replaces itself and restarts. A running stopwatch keeps counting through the restart. In 1.4.0 to 1.6.x the same thing is an **Update Knot** row at the bottom of the sidebar.

From 1.5.2 there is also an update button (an arrow in a circle) at the bottom of the sidebar, next to Settings, all the time. Click it to check for a new version. When one is out it turns blue with a dot. In 1.4.0 to 1.5.1, check by hand from Settings > **Check for updates**.

If Knot can't replace itself, for example because it isn't in your Applications folder, it opens the new disk image instead. Quit Knot and drag the new copy into Applications.

Versions before 1.4.0 have no update button. Update those once by hand: download the newest `.dmg` from the link above and drag Knot into Applications, replacing the old copy.

Your tasks are kept either way. They live in your Application Support folder, not inside the app.

## Connect to Claude

Knot can let [Claude](https://claude.ai/download) read and change your tasks when you ask it to: "add these to my Errands list", "what's overdue?", "plan my week". It works with the Claude app for Mac and with Claude Code, through a connector (an MCP server) inside Knot.

1. In Knot, click the settings button at the bottom of the sidebar and turn on **Connect to Claude**.
2. Quit Claude and open it again. In Claude Code, start a new session.
3. Ask Claude something about your tasks. It asks your permission before it first uses each of Knot's tools.

Claude can add, change, complete, delete and restore tasks, edit their notes and subtasks, manage lists and tags, put tasks in order, run the stopwatch and log time. Its changes show in Knot straight away. Tasks and lists it deletes go to Recently deleted, and it can't empty that. If Knot isn't open, it opens in the background when Claude needs it.

The connector talks to Knot on your Mac only, not over the network. What Claude reads from Knot becomes part of your conversation, so it is sent to Anthropic like anything else you tell Claude. Turn the switch off to disconnect.

If your copy of Claude Code isn't found, connect it yourself:

```bash
claude mcp add --scope user knot /Applications/Knot.app/Contents/Resources/knot-mcp
```

## Features

- Lists with a colour each, and an All tasks board showing every list side by side
- Today, Calendar, Starred, Completed, and Recently deleted views
- Notes and subtasks on every task, written together like a note. Type `[]` and a space (or press `⇧⌘L`) to make a line a subtask, and drag any line by the grip at its left to move it. The subtasks show under the task in every list, and the notes stay in its details
- Pages, for a task that is really a list of tasks. Hover it and click the sheet button, or press `⇧Return` in quick add. A page shows how much of it is done, opens in one click, and sits under its list in the sidebar
- A date for any subtask: it puts the task on Today, and shows in the calendar where you can tick it or drag it to another day
- Due date and time, reminders, recurrence, and time spent
- A stopwatch for any task, plus an open stopwatch, with a day timeline of your sessions and per-day totals in the calendar
- A full-screen stopwatch that shows only the timer, filling the screen: click **Full screen** on the Stopwatch page or press F. Space starts and pauses, Esc leaves
- An offer of a break on the Stopwatch page after 50 minutes of work without one
- Tags such as Productive, Break and Relaxing, with time on break-tagged tasks counted as breaks rather than work
- Mark tasks done for the day from the stopwatch's Today list, and drag that list into any order
- Drag to reorder tasks; manual, due-date, or starred-first sorting
- Native macOS notifications and a Dock badge
- Dark by default, with light and follow-the-Mac options
- Optional open at login
- Keyboard shortcuts: `⌘K` to search, `⌘N` for a new task
- Data saved as JSON in `~/Library/Application Support/Knot`, with a backup of the previous save and a daily copy for the last 7 days in the `Backups` folder
- Export and import your data from Settings, for example to move to a new Mac
- Works with Claude: ask it to add, find, plan or tidy your tasks ([how to connect](#connect-to-claude))
- Updates itself from GitHub Releases with one click. The update check is the only thing Knot sends over the network.

## Build from source

You need Node.js 20 or newer.

```bash
git clone https://github.com/Adrish7/Knot.git
cd Knot
npm install
npm run dev        # runs Knot in development with live reload
npm run dist       # builds release/Knot-mac-arm64.dmg
```

The connector for Claude lives in `mcp/`: `tools.ts` describes the tools, and `server.ts` passes calls to the running app, where `src/assistant.ts` carries them out. `npm run mcp:check` checks that the built connector starts.

`npm run typecheck` checks types and `npm run package` builds an unpacked `.app` in `release/`.

## Releasing

Pushing a tag like `v1.5.2` runs the GitHub Actions workflow in `.github/workflows/release.yml`, which builds the DMG and attaches it to a GitHub Release for that tag. Bump `version` in `package.json` to match before tagging, and update the version, date and release-notes link under Download. The download link itself points at the latest release, so it doesn't change.

The in-app updater (`electron/updater.cjs`) reads the latest release from the GitHub API. A release is offered to users once it has a `Knot-mac-arm64.dmg` attached and its tag (`vX.Y.Z`) is newer than their version. Drafts and pre-releases are never offered.

`npm run downloads` prints how many times each release has been downloaded.

## License

[MIT](LICENSE)
