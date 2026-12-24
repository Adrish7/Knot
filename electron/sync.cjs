const { app, ipcMain } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

// Two files beside the data. `knot-sync.json` holds the server's address and the secret shared with
// the phone; it is written once, when syncing is set up (scripts/setup-sync.mjs). `knot-sync-state.json`
// is the record of when each piece of the data last changed (src/sync).
const configPath = () => path.join(app.getPath('userData'), 'knot-sync.json')
const statePath = () => path.join(app.getPath('userData'), 'knot-sync-state.json')

function readJson(target) {
  try {
    return JSON.parse(fs.readFileSync(target, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Could not read', path.basename(target), error)
    return null
  }
}

// Always after the data itself: a record that is behind the data only sends a change twice, but one
// that is ahead of it would take the older data for a new change and undo what the phone did.
function saveSyncState(state) {
  if (!state) return
  const target = statePath()
  fs.writeFileSync(`${target}.tmp`, JSON.stringify(state), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(`${target}.tmp`, target)
}

// The data came back from a backup, so it is older than the record says. Without the record it
// joins as data from before syncing, and everything newer comes back from the server.
function forgetSyncState() {
  fs.rmSync(statePath(), { force: true })
}

function registerSync() {
  ipcMain.handle('knot:sync-setup', () => {
    const config = readJson(configPath())
    return config ? { config, state: readJson(statePath()) } : null
  })
  ipcMain.handle('knot:save-sync-state', (_event, state) => { saveSyncState(state); return true })
}

module.exports = { registerSync, saveSyncState, forgetSyncState }
