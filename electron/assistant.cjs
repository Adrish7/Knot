// Lets Claude work in Knot. Claude starts Knot's connector (mcp/server.ts), which passes each call to
// this process over a socket in Knot's data folder that only this Mac account can open. The window
// holds the data, so calls are answered there; when there is no window, one is made without showing it.
//
// Settings > Connect to Claude adds the connector to the Claude app's settings file and, through its
// own command, to Claude Code. Turning it off takes it out of both.
const { app, ipcMain } = require('electron')
const { execFile } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')

const run = promisify(execFile)

const WINDOW_READY_WITHIN_MS = 20_000
const WINDOW_ANSWER_WITHIN_MS = 10_000
const MAX_REQUEST_LENGTH = 8 * 1024 * 1024

// ----- Passing calls to the window

const readyWindows = new WeakSet() // the webContents whose data is loaded and which take calls
const waiting = new Map() // call id -> what to do with its answer
let onReady = []

function whenReady(window) {
  if (readyWindows.has(window.webContents)) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { onReady = onReady.filter((item) => item !== settle); reject(new Error('Knot took too long to open.')) }, WINDOW_READY_WITHIN_MS)
    const settle = (webContents) => {
      if (webContents !== window.webContents) return false
      clearTimeout(timer)
      resolve()
      return true
    }
    onReady.push(settle)
  })
}

async function askWindow(window, tool, args) {
  await whenReady(window)
  const id = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const finish = (settle, value) => { clearTimeout(timer); waiting.delete(id); settle(value) }
    const timer = setTimeout(() => finish(reject, new Error('Knot did not answer in time. The change may or may not have been made, so check before trying again.')), WINDOW_ANSWER_WITHIN_MS)
    waiting.set(id, { webContents: window.webContents, answer: (reply) => finish(resolve, reply) })
    window.webContents.send('knot:assistant-call', { id, tool, args })
  })
}

// When a page goes (a reload, or its window closing) it takes the calls it was sent with it.
const watched = new WeakSet()
function watch(webContents) {
  if (watched.has(webContents)) return
  watched.add(webContents)
  const gone = () => {
    readyWindows.delete(webContents)
    for (const call of [...waiting.values()]) {
      if (call.webContents === webContents) call.answer({ error: 'Knot’s window closed or reloaded before it answered. The change may or may not have been made, so check before trying again.' })
    }
  }
  webContents.on('did-navigate', gone)
  webContents.on('render-process-gone', gone)
  webContents.on('destroyed', gone)
}

ipcMain.on('knot:assistant-ready', (event) => {
  watch(event.sender)
  readyWindows.add(event.sender)
  onReady = onReady.filter((settle) => !settle(event.sender))
})

ipcMain.on('knot:assistant-answer', (event, id, reply) => {
  const call = waiting.get(id)
  if (call && call.webContents === event.sender) call.answer(reply)
})

function socketPath() {
  return path.join(app.getPath('userData'), 'assistant.sock')
}

// One call per connection: a line of JSON in, a line of JSON out.
function listen(getWindow) {
  const server = net.createServer((socket) => {
    let received = ''
    let taken = false
    socket.setEncoding('utf8')
    socket.on('error', () => {})
    socket.on('data', async (chunk) => {
      if (taken) return
      received += chunk
      if (received.length > MAX_REQUEST_LENGTH) { socket.destroy(); return }
      if (!received.endsWith('\n')) return
      taken = true
      let reply
      try {
        const { tool, args } = JSON.parse(received)
        reply = await askWindow(getWindow(), String(tool), args)
      } catch (error) {
        reply = { error: error instanceof Error ? error.message : String(error) }
      }
      if (!socket.destroyed) socket.end(`${JSON.stringify(reply)}\n`)
    })
  })
  server.on('error', (error) => console.error('Claude cannot reach Knot:', error))
  // Only one Knot runs, so a socket already there was left by one that stopped suddenly.
  fs.rmSync(socketPath(), { force: true })
  server.listen(socketPath(), () => fs.chmodSync(socketPath(), 0o600))
  app.on('will-quit', () => server.close())
}

// ----- Connecting and disconnecting

const desktopFolder = () => path.join(app.getPath('appData'), 'Claude')
const desktopConfig = () => path.join(desktopFolder(), 'claude_desktop_config.json')
const codeConfig = () => path.join(os.homedir(), '.claude.json')
const connector = () => path.join(process.resourcesPath, 'knot-mcp')

function claudeCode() {
  return [
    path.join(os.homedir(), '.local/bin/claude'),
    path.join(os.homedir(), '.claude/local/claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
  ].find((candidate) => fs.existsSync(candidate)) ?? null
}

function runClaudeCode(cli, args) {
  const env = { ...process.env, PATH: ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':') }
  return run(cli, args, { cwd: os.homedir(), env, timeout: 20_000 })
}

// The settings in a file, {} when there is no file. Throws when there is one that can't be read.
function readSettings(file) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
  const settings = text.trim() === '' ? {} : JSON.parse(text)
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('Not a settings file')
  return settings
}

function connectedIn(file) {
  try {
    return readSettings(file).mcpServers?.knot?.command === connector()
  } catch {
    return false
  }
}

// Everything else in the file stays as it was. Claude reads it again before it saves its own changes.
function writeDesktopServer(server) {
  const file = fs.existsSync(desktopConfig()) ? fs.realpathSync(desktopConfig()) : desktopConfig()
  const settings = readSettings(file)
  const servers = { ...settings.mcpServers }
  if (server) servers.knot = server
  else delete servers.knot
  const temporary = `${file}.knot-tmp`
  const mode = fs.existsSync(file) ? fs.statSync(file).mode & 0o777 : 0o600
  fs.writeFileSync(temporary, `${JSON.stringify({ ...settings, mcpServers: servers }, null, 2)}\n`, { mode })
  fs.renameSync(temporary, file)
}

function status() {
  return { supported: app.isPackaged && process.platform === 'darwin', connected: connectedIn(desktopConfig()) || connectedIn(codeConfig()) }
}

async function connect() {
  if (connector().startsWith('/Volumes/') || connector().includes('/AppTranslocation/')) return { ok: false, message: 'Move Knot to Applications first' }
  const cli = claudeCode()
  const desktop = fs.existsSync(desktopFolder())
  if (!desktop && !cli) return { ok: false, message: 'Install Claude for Mac first' }
  const done = []
  if (desktop) {
    try {
      writeDesktopServer({ command: connector(), args: [] })
      done.push('desktop')
    } catch (error) {
      console.error('Could not add Knot to the Claude app:', error)
    }
  }
  if (cli) {
    try {
      // Adding refuses a name already there, for example from a copy of Knot kept somewhere else.
      await runClaudeCode(cli, ['mcp', 'remove', '--scope', 'user', 'knot']).catch(() => {})
      await runClaudeCode(cli, ['mcp', 'add', '--scope', 'user', 'knot', connector()])
      done.push('code')
    } catch (error) {
      console.error('Could not add Knot to Claude Code:', error)
    }
  }
  if (done.includes('desktop')) return { ok: true, message: 'Connected. Quit and reopen Claude to finish' }
  if (done.includes('code')) return { ok: !desktop, message: desktop ? 'Connected to Claude Code, but not to the Claude app' : 'Connected. Start a new Claude Code session' }
  return { ok: false, message: 'Couldn’t change Claude’s settings' }
}

async function disconnect() {
  try {
    if (readSettings(desktopConfig()).mcpServers?.knot) writeDesktopServer(null)
    const cli = claudeCode()
    if (cli && readSettings(codeConfig()).mcpServers?.knot) await runClaudeCode(cli, ['mcp', 'remove', '--scope', 'user', 'knot'])
    return { ok: true, message: 'Claude is disconnected' }
  } catch (error) {
    console.error('Could not take Knot out of Claude’s settings:', error)
    return { ok: false, message: 'Couldn’t change Claude’s settings' }
  }
}

function registerAssistant(getWindow) {
  listen(getWindow)
  ipcMain.handle('knot:claude-status', () => status())
  ipcMain.handle('knot:claude-connect', async (_event, enabled) => ({ ...await (enabled ? connect() : disconnect()), connected: status().connected }))
}

module.exports = { registerAssistant }
