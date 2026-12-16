import { app, BrowserWindow, dialog, ipcMain, nativeImage } from 'electron'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, promises as fs } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { applyMarks } from '@shared/claudeTools'
import type { ClaudeAsk, ClaudeLinkStatus, ClaudeMarkInput, Shot } from '@shared/types'
import { callTool, type ClaudeSource } from './claudeTools'
import { exportXmp } from './exporter'
import { cacheDir, getSettings, listProjects, loadProject, safeId, saveProject } from './store'

/**
 * Lets Claude use Sift while it is open. Claude starts a small bridge (src/mcp/bridge.ts)
 * that reaches this server on 127.0.0.1, with a token kept in the data folder.
 */

const linkFile = (): string => join(app.getPath('userData'), 'claude-link.json')
let server: Server | null = null
let token = ''

// --- questions for the studio window, which holds the open shoot and its scores ---

let asked = 0
const waiting = new Map<number, (value: unknown) => void>()

ipcMain.handle('claude:answer', (_e, id: number, value: unknown) => {
  waiting.get(id)?.(value)
  waiting.delete(id)
})

type AskBody = ClaudeAsk extends infer A ? (A extends ClaudeAsk ? Omit<A, 'id'> : never) : never

function ask<T>(studio: () => BrowserWindow | null, body: AskBody, waitMs = 15_000): Promise<T | null> {
  const win = studio()
  if (!win || win.isDestroyed()) return Promise.resolve(null)
  const id = ++asked
  return new Promise((resolve) => {
    const timer = setTimeout(() => (waiting.delete(id), resolve(null)), waitMs)
    waiting.set(id, (v) => (clearTimeout(timer), resolve(v as T | null)))
    win.webContents.send('claude:ask', { id, ...body })
  })
}

const LARGE = 1568

function source(studio: () => BrowserWindow | null, changed: (name: string) => void): ClaudeSource {
  return {
    listProjects: async () => (await listProjects()).filter((p) => !p.id.startsWith('style-')),
    loadProject,
    liveShots: (projectId) => ask<Shot[]>(studio, { kind: 'frames', projectId }),
    image: async (projectId, shotId, size) => {
      const dir = cacheDir(projectId)
      safeId(shotId)
      if (size === 'small') return fs.readFile(join(dir, `${shotId}_t.jpg`)).catch(() => null)
      const img = nativeImage.createFromPath(join(dir, `${shotId}.jpg`))
      if (img.isEmpty()) return null
      const { width, height } = img.getSize()
      const scale = Math.min(1, LARGE / Math.max(width, height))
      return (scale < 1 ? img.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'good' }) : img).toJPEG(85)
    },
    handOff: async (project, items) => {
      const win = studio()
      const picks = items.filter((i) => i.label === 'Green').length
      const options = {
        type: 'question' as const,
        title: 'Claude asks to hand off',
        message: `Claude asks to write ratings and labels for "${project.name}" to Lightroom.`,
        detail: `${picks} pick${picks === 1 ? '' : 's'} (Green) and ${items.length - picks} reject${items.length - picks === 1 ? '' : 's'} (Red) go into the small XMP sidecar files beside the RAW files. The RAW files are never changed.`,
        buttons: ['Allow', "Don't allow"],
        defaultId: 1,
        cancelId: 1
      }
      win?.show()
      const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
      if (response !== 0) return null
      const r = await exportXmp(items)
      // Kept with the shoot, so a later read-back can tell the photographer's Lightroom changes from Sift's own.
      const failed = new Set(r.failed.map((f) => f.path))
      await ask(studio, { kind: 'act', action: { do: 'sent', projectId: project.id, items: items.filter((i) => !failed.has(i.path)) } }).catch(() => null)
      return { written: r.written, failed: r.failed.length, why: r.failed[0]?.error }
    },
    // Opening a large shoot scores it again, which can take a while.
    act: (action) => ask<unknown>(studio, { kind: 'act', action }, 120_000),
    propose: async (projectId, marks: ClaudeMarkInput[]) => {
      // The open shoot changes in the window, so the photographer's own unsaved work is never overwritten.
      const live = await ask<number>(studio, { kind: 'mark', projectId, marks })
      if (live !== null) return live
      const { project, changed: count } = applyMarks(await loadProject(projectId), marks)
      await saveProject(project, false)
      changed(`project:${projectId}`)
      return count
    }
  }
}

// --- the local server ---

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > 1_000_000) req.destroy(new Error('Too large'))
      else chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function authorised(req: IncomingMessage): boolean {
  // Only the bridge, on this computer, with the token: never a web page that found the port.
  if (req.headers.origin || !/^127\.0\.0\.1:\d+$/.test(req.headers.host ?? '')) return false
  const given = Buffer.from(String(req.headers.authorization ?? '').replace(/^Bearer /, ''))
  const want = Buffer.from(token)
  return given.length === want.length && timingSafeEqual(given, want)
}

export async function startLink(studio: () => BrowserWindow | null, changed: (name: string) => void): Promise<void> {
  if (server) return
  token = randomBytes(24).toString('hex')
  const src = source(studio, changed)
  const s = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/call' || !authorised(req)) {
      res.writeHead(404).end()
      return
    }
    try {
      const { name, arguments: args } = JSON.parse(await readBody(req)) as { name: string; arguments?: Record<string, unknown> }
      const result = await callTool(src, String(name), args ?? {})
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result))
    } catch {
      res.writeHead(400).end()
    }
  })
  server = s
  await new Promise<void>((resolve, reject) => s.once('error', reject).listen(0, '127.0.0.1', () => resolve()))
  const port = (s.address() as { port: number }).port
  await fs.writeFile(linkFile(), JSON.stringify({ port, token, pid: process.pid }), { mode: 0o600 })
}

export async function stopLink(): Promise<void> {
  const s = server
  server = null
  await fs.rm(linkFile(), { force: true })
  if (s) await new Promise<void>((resolve) => s.close(() => resolve()))
}

/** Turns the connection on or off to match the setting. */
export async function syncLink(studio: () => BrowserWindow | null, changed: (name: string) => void): Promise<void> {
  if ((await getSettings()).claudeLink) await startLink(studio, changed)
  else await stopLink()
}

// --- adding Sift to the Claude desktop app ---

function bridgePath(): string {
  return app.isPackaged ? join(process.resourcesPath, 'app.asar.unpacked', 'out', 'main', 'mcp.js') : join(app.getAppPath(), 'out', 'main', 'mcp.js')
}

function entry(): ClaudeLinkStatus['config'] {
  return { command: process.execPath, args: [bridgePath()], env: { ELECTRON_RUN_AS_NODE: '1', SIFT_DATA: app.getPath('userData'), SIFT_VERSION: app.getVersion() } }
}

/** Where the Claude desktop app keeps its configuration: the usual place, and the Microsoft Store install's own. */
async function configFiles(): Promise<string[]> {
  const name = 'claude_desktop_config.json'
  const found = [join(app.getPath('appData'), 'Claude', name)]
  const local = process.env.LOCALAPPDATA
  if (process.platform === 'win32' && local) {
    const packages = join(local, 'Packages')
    for (const dir of await fs.readdir(packages).catch(() => [] as string[])) {
      if (/^(AnthropicPBC\.)?Claude/i.test(dir)) found.push(join(packages, dir, 'LocalCache', 'Roaming', 'Claude', name))
    }
    // Newer Store builds read their configuration from %LOCALAPPDATA%\Claude-Data\claude_<id>, not from the places above.
    const data = join(local, 'Claude-Data')
    for (const dir of await fs.readdir(data).catch(() => [] as string[])) {
      if (/^claude/i.test(dir)) found.push(join(data, dir, name))
    }
  }
  return found.filter((f) => existsSync(dirname(f)))
}

async function readConfig(file: string): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw new Error(`Claude's configuration at ${file} could not be read, so it was left alone.`)
  }
}

export async function linkStatus(): Promise<ClaudeLinkStatus> {
  const files = await configFiles()
  let installed = false
  for (const f of files) {
    const servers = (await readConfig(f).catch(() => ({}))) as { mcpServers?: Record<string, unknown> }
    if (servers.mcpServers?.sift) installed = true
  }
  return { on: !!server, config: entry(), configFile: files[0] ?? null, installed }
}

export async function installInClaude(): Promise<ClaudeLinkStatus> {
  const files = await configFiles()
  if (!files.length) throw new Error('The Claude desktop app was not found on this computer. Install it, open it once, then try again.')
  for (const file of files) {
    const config = await readConfig(file)
    if (existsSync(file)) await fs.copyFile(file, `${file}.before-sift`).catch(() => {})
    const servers = (config.mcpServers ?? {}) as Record<string, unknown>
    await fs.writeFile(file, JSON.stringify({ ...config, mcpServers: { ...servers, sift: entry() } }, null, 2))
  }
  return linkStatus()
}
