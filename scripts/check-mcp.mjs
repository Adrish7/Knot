// Starts the built connector the way Claude does and asks what it offers. Knot itself is not opened.
import { spawn } from 'node:child_process'

const connector = spawn(process.execPath, ['dist/mcp/server.cjs'], { stdio: ['pipe', 'pipe', 'inherit'] })
const fail = (reason) => { console.error(`The connector for Claude does not work: ${reason}`); connector.kill(); process.exit(1) }
const timer = setTimeout(() => fail('no answer within 10 seconds'), 10_000)
const send = (message) => connector.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
connector.on('exit', (code) => fail(`it stopped with code ${code}`))

let received = ''
connector.stdout.setEncoding('utf8').on('data', (chunk) => {
  received += chunk
  const lines = received.split('\n')
  received = lines.pop()
  for (const line of lines) {
    const { id, result, error } = JSON.parse(line)
    if (error) fail(error.message)
    if (id === 1) {
      send({ method: 'notifications/initialized' })
      send({ id: 2, method: 'tools/list', params: {} })
    }
    if (id === 2) {
      if (!result.tools?.length) fail('it offers no tools')
      console.log(`The connector for Claude works: ${result.tools.length} tools`)
      clearTimeout(timer)
      connector.removeAllListeners('exit')
      connector.kill()
    }
  }
})
send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '1' } } })
