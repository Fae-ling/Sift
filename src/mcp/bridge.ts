/**
 * The small program Claude starts to reach Sift (an MCP server over stdio).
 * It runs on Sift's own executable with ELECTRON_RUN_AS_NODE=1 and passes each
 * tool call to the open app, over a local connection only the app and this user can read.
 */
import { readFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { ToolResult } from '@shared/claudeTools'
import { handle, type RpcMessage } from './protocol'

const dataFolder = process.env.SIFT_DATA ?? ''

function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  // Read the link each time: Sift writes a new one whenever it starts.
  const link = JSON.parse(readFileSync(join(dataFolder, 'claude-link.json'), 'utf8')) as { port: number; token: string }
  const body = JSON.stringify({ name, arguments: args })
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port: link.port, path: '/call', method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${link.token}`, 'content-length': Buffer.byteLength(body) }, timeout: 120_000 },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => (res.statusCode === 200 ? resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) : reject(new Error(`HTTP ${res.statusCode}`))))
      }
    )
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
    req.end(body)
  })
}

const version = process.env.SIFT_VERSION ?? '0'
const out = (msg: object): void => void process.stdout.write(JSON.stringify(msg) + '\n')

createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return
  let msg: RpcMessage
  try {
    msg = JSON.parse(line)
  } catch {
    out({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
    return
  }
  void handle(msg, call, version).then((reply) => reply && out(reply))
})
