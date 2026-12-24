// Puts the sync server and the phone app online, on the Cloudflare account wrangler is signed in to,
// and tells Knot on this Mac about it. Run it again to update them: the secret stays the same, so the
// phone stays connected.
import { spawnSync } from 'node:child_process'
import { createHash, hkdfSync, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'

const root = path.join(import.meta.dirname, '..')
const userData = path.join(homedir(), 'Library', 'Application Support', 'Knot')
const configPath = path.join(userData, 'knot-sync.json')
const dataPath = path.join(userData, 'knot-data.json')
const temporary = mkdtempSync(path.join(tmpdir(), 'knot-setup-'))

function run(command, args, options = {}) {
  const { status } = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', ...options.env } })
  if (status !== 0) throw new Error(`${command} ${args[0]} ${args[1] ?? ''} failed`)
}

try {
  if (!existsSync(userData)) throw new Error('Knot has not been opened on this Mac yet.')
  const known = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : null
  const secret = known?.secret ?? randomBytes(32).toString('base64url')
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) throw new Error(`${configPath} is damaged.`)
  // The same two steps as src/sync/secret.ts. The server is only ever given the hash.
  const token = Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'base64url'), Buffer.alloc(32), 'knot-sync/server', 32)).toString('base64url')

  run('npm', ['run', 'build:phone'])
  const secrets = path.join(temporary, 'secrets.json')
  const report = path.join(temporary, 'report.ndjson')
  writeFileSync(secrets, JSON.stringify({ TOKEN_HASH: createHash('sha256').update(token).digest('hex') }), { mode: 0o600 })
  run('npx', ['wrangler', 'deploy', '--secrets-file', secrets], { cwd: path.join(root, 'server'), env: { WRANGLER_OUTPUT_FILE_PATH: report } })
  const deployed = readFileSync(report, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).find((entry) => entry.type === 'deploy')
  const server = deployed?.targets?.find((target) => /^https:\/\/[^/]+\.workers\.dev$/.test(target))
  if (!server) throw new Error('Cloudflare did not say where the server is.')
  if (known && known.server !== server) throw new Error(`The server moved from ${known.server} to ${server}. The phone would have to be connected again.`)

  // A new address can take a minute or two to start working.
  const answers = async (headers) => fetch(`${server}/api/changes?after=0&epoch=`, { headers }).then((response) => response.status, () => 0)
  const deadline = Date.now() + 180_000
  while (await answers({ Authorization: `Bearer ${token}` }) !== 200) {
    if (Date.now() > deadline) throw new Error(`${server} is not answering yet. Run this again in a few minutes.`)
    await new Promise((resolve) => setTimeout(resolve, 3000))
  }
  if (await answers({}) !== 401) throw new Error('The server lets strangers in, so Knot was not connected to it.')

  if (!known) {
    if (existsSync(dataPath)) copyFileSync(dataPath, path.join(userData, `knot-data.before-phone-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15).replace('T', '-')}.json`))
    writeFileSync(`${configPath}.tmp`, JSON.stringify({ server, secret }), { mode: 0o600 })
    renameSync(`${configPath}.tmp`, configPath)
  }
  console.log(`\nOnline at ${server}\n${known ? 'Updated.' : 'Quit Knot and open it again, then choose Settings, iPhone.'}`)
} catch (error) {
  console.error(`\n${error.message}`)
  process.exitCode = 1
} finally { rmSync(temporary, { recursive: true, force: true }) }
