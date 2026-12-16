import type { ClaudeAction, ClaudeMarkInput, Project, ProjectSummary, Shot } from '@shared/types'
import type { ToolResult } from '@shared/claudeTools'

/** What the tools need from the app; the main process gives the real thing, tests a fake. */
export interface ClaudeSource {
  listProjects(): Promise<ProjectSummary[]>
  loadProject(id: string): Promise<Project>
  /** The shoot as the studio window holds it, with scores, when it is the one open there. */
  liveShots(projectId: string): Promise<Shot[] | null>
  /** A thumbnail or a preview of a frame, as JPEG; null if there is none yet. */
  image(projectId: string, shotId: string, size: 'small' | 'large'): Promise<Buffer | null>
  /** Records proposals; returns how many frames changed. */
  propose(projectId: string, marks: ClaudeMarkInput[]): Promise<number>
  /** Starts work in the studio window; null when there is no window to do it. */
  act(action: ClaudeAction): Promise<unknown>
}

const text = (value: unknown): ToolResult => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] })
const fail = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true })

class ToolError extends Error {}

const str = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new ToolError(`${what} is required.`)
  return v.trim()
}

async function findShoot(src: ClaudeSource, ref: unknown): Promise<ProjectSummary> {
  const want = str(ref, 'shoot')
  const all = await src.listProjects()
  const lower = want.toLowerCase()
  const hit = all.find((p) => p.id === want) ?? all.find((p) => p.name.toLowerCase() === lower) ?? all.filter((p) => p.name.toLowerCase().includes(lower)).at(0)
  if (!hit) throw new ToolError(`No shoot called "${want}". Call list_shoots to see them.`)
  return hit
}

/** The shoot's frames, with scores when it is open in Sift. */
async function shotsOf(src: ClaudeSource, id: string): Promise<{ project: Project; shots: Shot[]; live: boolean }> {
  const project = await src.loadProject(id)
  const live = await src.liveShots(id)
  return { project, shots: live ?? project.shots, live: !!live }
}

function findFrame(shots: Shot[], ref: string): Shot {
  const lower = ref.toLowerCase()
  const hit = shots.find((s) => s.id === ref) ?? shots.find((s) => s.name.toLowerCase() === lower) ?? shots.find((s) => s.name.toLowerCase().replace(/\.[^.]+$/, '') === lower)
  if (!hit) throw new ToolError(`No frame "${ref}" in this shoot.`)
  return hit
}

const clock = (t: number): string => new Date(t).toISOString().slice(11, 19)

/** One frame as Claude reads it: only what is known, in short fields. */
export function frameRow(s: Shot): Record<string, unknown> {
  const row: Record<string, unknown> = { id: s.id, file: s.name, time: clock(s.time), scene: s.sceneId, burst: s.stackId }
  if (s.decision) row.decision = s.decision
  if (s.rating) row.stars = s.rating
  if (s.suggestion) row.suggestion = s.suggestion
  if (s.score) {
    row.score = Math.round(s.score.overall)
    row.craft = Math.round(s.score.craft)
    if (s.score.moment !== null) row.moment = Math.round(s.score.moment)
    if (s.score.warnings.length) row.warnings = s.score.warnings
    if (s.score.gem) row.gem = true
    const notes = [...s.score.notes, ...s.score.momentNotes].slice(0, 3)
    if (notes.length) row.notes = notes
    if (s.score.happening) row.happening = s.score.happening
  }
  if (s.read?.note) row.read = s.read.note
  if (s.chapter) row.chapter = s.chapter
  if (s.why?.length) row.rejectedFor = s.why
  if (s.claude) row.proposed = s.claude.note ? `${s.claude.decision}: ${s.claude.note}` : s.claude.decision
  if (s.error) row.error = s.error
  return row
}

const count = (shots: Shot[]): Record<string, number> => ({
  frames: shots.length,
  picked: shots.filter((s) => s.decision === 'pick').length,
  rejected: shots.filter((s) => s.decision === 'reject').length,
  undecided: shots.filter((s) => s.decision === null).length,
  suggested: shots.filter((s) => s.suggestion === 'pick').length,
  proposed: shots.filter((s) => s.claude).length
})

export function overview(project: Project, shots: Shot[], live: boolean): Record<string, unknown> {
  const scenes = new Map<number, Shot[]>()
  for (const s of [...shots].sort((a, b) => a.time - b.time)) scenes.set(s.sceneId ?? 0, [...(scenes.get(s.sceneId ?? 0) ?? []), s])
  return {
    id: project.id,
    name: project.name,
    genre: project.genre,
    brief: project.brief,
    ...count(shots),
    scores: live ? 'included' : 'not available: the shoot is not open in Sift. Ask the photographer to open it for scores.',
    scenes: [...scenes].map(([scene, list]) => ({
      scene,
      from: clock(list[0].time),
      to: clock(list[list.length - 1].time),
      bursts: new Set(list.map((s) => s.stackId)).size,
      chapter: list.find((s) => s.chapter)?.chapter,
      ...count(list)
    }))
  }
}

const SHOW: Record<string, (s: Shot) => boolean> = {
  all: () => true,
  undecided: (s) => s.decision === null,
  picks: (s) => s.decision === 'pick',
  rejects: (s) => s.decision === 'reject',
  suggested: (s) => s.suggestion === 'pick',
  proposed: (s) => !!s.claude
}

type Args = Record<string, unknown>

/** What the window answered: a summary, or why it could not. */
function acted(answer: unknown): ToolResult {
  if (answer === null || answer === undefined) throw new ToolError("Sift's window is not open or did not answer.")
  const error = (answer as { error?: unknown }).error
  if (typeof error === 'string') throw new ToolError(error)
  return text(answer)
}

async function run(src: ClaudeSource, name: string, args: Args): Promise<ToolResult> {
  switch (name) {
    case 'list_shoots': {
      const all = await src.listProjects()
      return text(all.map((p) => ({ id: p.id, name: p.name, genre: p.genre, client: p.client || undefined, frames: p.shotCount, picked: p.pickCount, updated: new Date(p.updatedAt).toISOString().slice(0, 10) })))
    }
    case 'shoot_overview': {
      const { id } = await findShoot(src, args.shoot)
      const { project, shots, live } = await shotsOf(src, id)
      return text(overview(project, shots, live))
    }
    case 'list_frames': {
      const { id } = await findShoot(src, args.shoot)
      const { shots, live } = await shotsOf(src, id)
      const show = SHOW[typeof args.show === 'string' ? args.show : 'all'] ?? SHOW.all
      const list = shots
        .filter((s) => (typeof args.scene === 'number' ? s.sceneId === args.scene : true) && (typeof args.burst === 'number' ? s.stackId === args.burst : true) && show(s))
        .sort((a, b) => a.time - b.time)
      const offset = Math.max(0, Math.floor(Number(args.offset) || 0))
      const limit = Math.min(200, Math.max(1, Math.floor(Number(args.limit) || 60)))
      const page = list.slice(offset, offset + limit)
      return text({ total: list.length, offset, shown: page.length, scores: live, frames: page.map(frameRow) })
    }
    case 'view_frames': {
      const { id } = await findShoot(src, args.shoot)
      const size = args.size === 'large' ? 'large' : 'small'
      const refs = Array.isArray(args.frames) ? args.frames.map(String) : []
      if (!refs.length) throw new ToolError('frames is required.')
      const most = size === 'large' ? 4 : 24
      if (refs.length > most) throw new ToolError(`At most ${most} ${size} frames at once.`)
      const { shots } = await shotsOf(src, id)
      const out: ToolResult = { content: [] }
      for (const ref of refs) {
        const shot = findFrame(shots, ref)
        const img = await src.image(id, shot.id, size)
        out.content.push({ type: 'text', text: `${shot.name} (${shot.id}), scene ${shot.sceneId ?? '?'}, burst ${shot.stackId ?? '?'}${img ? '' : ': no preview yet'}` })
        if (img) out.content.push({ type: 'image', data: img.toString('base64'), mimeType: 'image/jpeg' })
      }
      return out
    }
    case 'propose': {
      const { id, name: shootName } = await findShoot(src, args.shoot)
      const marks = Array.isArray(args.marks) ? (args.marks as Args[]) : []
      if (!marks.length) throw new ToolError('marks is required.')
      const { shots } = await shotsOf(src, id)
      const input: ClaudeMarkInput[] = marks.map((m) => {
        const decision = m.decision
        if (decision !== 'pick' && decision !== 'reject' && decision !== 'clear') throw new ToolError(`decision must be pick, reject or clear, not ${String(decision)}.`)
        const note = typeof m.note === 'string' && m.note.trim() ? m.note.trim().slice(0, 300) : undefined
        return { id: findFrame(shots, str(m.frame, 'frame')).id, decision, note }
      })
      const changed = await src.propose(id, input)
      return text(`${changed} proposal${changed === 1 ? '' : 's'} recorded in "${shootName}". The photographer sees them in Sift and decides.`)
    }
    case 'open_shoot': {
      const { id } = await findShoot(src, args.shoot)
      return acted(await src.act({ do: 'open', projectId: id }))
    }
    case 'import_folder': {
      const folder = str(args.folder, 'folder')
      const projectId = args.shoot ? (await findShoot(src, args.shoot)).id : undefined
      const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim().slice(0, 120) : undefined
      const style = typeof args.style === 'string' && args.style.trim() ? args.style.trim() : undefined
      return acted(await src.act({ do: 'import', folder, name, style, projectId }))
    }
    case 'reestimate': {
      const { id } = await findShoot(src, args.shoot)
      return acted(await src.act({ do: 'reestimate', projectId: id }))
    }
    case 'progress':
      return acted(await src.act({ do: 'progress' }))
    default:
      throw new ToolError(`Unknown tool: ${name}`)
  }
}

export async function callTool(src: ClaudeSource, name: string, args: Args = {}): Promise<ToolResult> {
  try {
    return await run(src, name, args ?? {})
  } catch (err) {
    if (err instanceof ToolError) return fail(err.message)
    return fail(`Sift could not do that: ${err instanceof Error ? err.message : String(err)}`)
  }
}
