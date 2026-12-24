import { spawn } from 'node:child_process'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { version } from '../package.json'
import { instructions, tools, type ToolDefinition } from './tools'

// The connector Claude starts (through Contents/Resources/knot-mcp in the app). It speaks MCP on
// stdin and stdout, and hands each call to the running Knot over a private socket in Knot's data
// folder. Knot is opened, in the background, only when a call needs it. Nothing else may be written
// to stdout.

const socketPath = process.env.KNOT_SOCKET ?? path.join(os.homedir(), 'Library', 'Application Support', 'Knot', 'assistant.sock')
const OPEN_WITHIN_MS = 25_000
const ANSWER_WITHIN_MS = 30_000

type Reply = { result: unknown } | { error: string }

class NotRunning extends Error {}

function ask(request: { tool: string; args: unknown }): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(socketPath)
    let connected = false
    let received = ''
    const finish = (settle: () => void) => { clearTimeout(timer); socket.destroy(); settle() }
    const lost = () => finish(() => reject(connected
      ? new Error('Knot stopped before it answered. The change may or may not have been made, so check before trying again.')
      : new NotRunning()))
    const timer = setTimeout(() => finish(() => reject(new Error('Knot did not answer in time. The change may or may not have been made, so check before trying again.'))), ANSWER_WITHIN_MS)
    socket.setEncoding('utf8')
    socket.on('connect', () => { connected = true; socket.write(`${JSON.stringify(request)}\n`) })
    socket.on('data', (chunk) => {
      received += chunk
      if (!received.endsWith('\n')) return
      finish(() => {
        try { resolve(JSON.parse(received) as Reply) } catch { reject(new Error('Knot gave an answer that could not be read.')) }
      })
    })
    socket.on('error', lost)
    socket.on('close', lost)
  })
}

function openKnot() {
  // …/Knot.app/Contents/MacOS/Knot, when run by the app itself.
  const bundle = /^(.*\.app)\/Contents\/MacOS\/Knot$/.exec(process.execPath)?.[1]
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE // `open` passes the environment on, and this would start Knot as plain Node
  // Behind everything else and without a window; clicking Knot in the Dock shows it.
  spawn('/usr/bin/open', ['-g', ...(bundle ? ['-a', bundle] : ['-b', 'com.adrish.knot']), '--args', '--background'], { stdio: 'ignore', env })
    .on('error', () => {})
}

async function askKnot(request: { tool: string; args: unknown }): Promise<Reply> {
  const deadline = Date.now() + OPEN_WITHIN_MS
  for (let opened = false; ;) {
    try {
      return await ask(request)
    } catch (error) {
      if (!(error instanceof NotRunning)) throw error
      if (Date.now() > deadline) throw new Error('Knot could not be reached. Ask the user to open Knot, and to update it if it is older than this connector.')
      if (!opened && !process.env.KNOT_SOCKET) openKnot()
      opened = true
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
}

const text = (value: string, isError = false) => ({ content: [{ type: 'text' as const, text: value }], isError })

serveStdio(() => {
  const server = new McpServer({ name: 'knot', title: 'Knot', version }, { instructions })
  for (const [name, tool] of Object.entries(tools) as [string, ToolDefinition][]) {
    server.registerTool(name, {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.input,
      annotations: { readOnlyHint: tool.kind === 'read', destructiveHint: tool.kind === 'delete' || name === 'edit_page', openWorldHint: false },
    }, async (args: unknown) => {
      try {
        const reply = await askKnot({ tool: name, args })
        return 'error' in reply ? text(reply.error, true) : text(JSON.stringify(reply.result))
      } catch (error) {
        return text(error instanceof Error ? error.message : String(error), true)
      }
    })
  }
  return server
  // Named here because bundling loses the streams the transport would find for itself.
}, { transport: new StdioServerTransport(process.stdin, process.stdout) })
