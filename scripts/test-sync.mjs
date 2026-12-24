// Runs the sync server on this machine, with a throwaway store, and the tests that talk to it.
import { spawn } from 'node:child_process'
import { createHash, hkdfSync, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const root = path.join(import.meta.dirname, '..')
const port = 8790
const pushPort = 8791
const secret = randomBytes(32)
const token = Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(32), 'knot-sync/server', 32)).toString('base64url')
const store = mkdtempSync(path.join(tmpdir(), 'knot-sync-test-'))
mkdirSync(path.join(root, 'dist-phone'), { recursive: true })

const server = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(port), '--persist-to', store,
  '--var', `TOKEN_HASH:${createHash('sha256').update(token).digest('hex')}`, '--var', `TEST_PUSH:http://127.0.0.1:${pushPort}`], {
  cwd: path.join(root, 'server'), detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
})
let output = ''
for (const stream of [server.stdout, server.stderr]) stream.on('data', (part) => { output += part })
const stop = () => { try { process.kill(-server.pid, 'SIGTERM') } catch { /* already gone */ } rmSync(store, { recursive: true, force: true }) }

try {
  const url = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 40_000
  while (!(await fetch(`${url}/api/changes`).then((response) => response.status === 401, () => false))) {
    if (Date.now() > deadline || server.exitCode !== null) throw new Error(`The server did not start:\n${output}`)
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  const tests = spawn('npx', ['vitest', 'run'], { cwd: root, stdio: 'inherit', env: { ...process.env, KNOT_TEST_SERVER: url, KNOT_TEST_SECRET: secret.toString('base64url'), KNOT_TEST_PUSH_PORT: String(pushPort) } })
  process.exitCode = await new Promise((resolve) => tests.on('exit', (code) => resolve(code ?? 1)))
  if (process.exitCode) console.log(output.split('\n').filter((line) => !/ (200 OK|101 Switching|401 Unauth)/.test(line)).join('\n').slice(-3000))
} finally { stop() }
