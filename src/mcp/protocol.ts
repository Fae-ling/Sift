import { CLAUDE_INSTRUCTIONS, CLAUDE_TOOLS, type ToolResult } from '@shared/claudeTools'

/**
 * The Model Context Protocol, as much of it as Sift needs: JSON-RPC messages,
 * one per line. Tool calls are passed on to the running app.
 */

export interface RpcMessage {
  jsonrpc: '2.0'
  id?: number | string | null
  method?: string
  params?: Record<string, unknown>
}

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

export const NOT_RUNNING =
  "Sift is not answering. Ask the photographer to open Sift and turn on 'Let Claude use Sift' in its Settings, then try again."

export async function handle(msg: RpcMessage, call: (name: string, args: Record<string, unknown>) => Promise<ToolResult>, version: string): Promise<object | null> {
  if (msg.id === undefined || msg.id === null) return null // a notification: nothing to answer
  const reply = (result: object): object => ({ jsonrpc: '2.0', id: msg.id, result })
  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion ?? '')
      return reply({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'sift', title: 'Sift', version },
        instructions: CLAUDE_INSTRUCTIONS
      })
    }
    case 'ping':
      return reply({})
    case 'tools/list':
      return reply({ tools: CLAUDE_TOOLS })
    case 'tools/call': {
      const name = String(msg.params?.name ?? '')
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>
      try {
        return reply(await call(name, args))
      } catch {
        return reply({ content: [{ type: 'text', text: NOT_RUNNING }], isError: true })
      }
    }
    default:
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } }
  }
}
