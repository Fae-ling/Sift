import type { ClaudeMarkInput, Shot } from './types'

/**
 * What Claude can do in Sift, as MCP tool definitions. The bridge Claude starts
 * (src/mcp/bridge.ts) lists these; the app itself (src/main/claudeTools.ts) carries them out.
 */

export interface ToolDef {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

const shoot = { type: 'string', description: "The shoot's id or name, as list_shoots gives it." }

export const CLAUDE_TOOLS: ToolDef[] = [
  {
    name: 'list_shoots',
    description: 'Lists the shoots (projects) in Sift, newest first, with how many frames each has and how many are picked, rejected and undecided.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'shoot_overview',
    description:
      "One shoot at a glance: its brief, its style, and each scene in time order with its bursts and how many frames are picked, rejected, undecided and suggested. Start here, then work scene by scene.",
    inputSchema: { type: 'object', properties: { shoot }, required: ['shoot'] }
  },
  {
    name: 'list_frames',
    description:
      "Lists frames of a shoot with what Sift knows of each: scene, burst, the photographer's decision and stars, Sift's suggestion and scores (0-100, only while the shoot is open in Sift), warnings such as closed eyes or soft focus, and any earlier proposal of yours. Narrow it to a scene or burst; it pages by offset and limit.",
    inputSchema: {
      type: 'object',
      properties: {
        shoot,
        scene: { type: 'number', description: 'Only this scene.' },
        burst: { type: 'number', description: 'Only this burst.' },
        show: { type: 'string', enum: ['all', 'undecided', 'picks', 'rejects', 'suggested', 'proposed'], description: "Which frames: 'suggested' are those Sift suggests keeping, 'proposed' those you have proposed something for. Default all." },
        offset: { type: 'number' },
        limit: { type: 'number', description: 'At most 200. Default 60.' }
      },
      required: ['shoot']
    }
  },
  {
    name: 'view_frames',
    description:
      "Shows frames as pictures, to judge them by eye. 'small' thumbnails (up to 24 at once) suit comparing a burst; 'large' previews (up to 4) suit checking focus, eyes and expression.",
    inputSchema: {
      type: 'object',
      properties: {
        shoot,
        frames: { type: 'array', items: { type: 'string' }, description: 'Frame ids or file names.' },
        size: { type: 'string', enum: ['small', 'large'], description: 'Default small.' }
      },
      required: ['shoot', 'frames']
    }
  },
  {
    name: 'propose',
    description:
      "Proposes picks and rejects. They show in Sift as your proposals, marked apart from the photographer's own decisions, with your note; the photographer accepts or changes them. 'clear' takes back an earlier proposal. Give a short note for each, in plain words: why this frame over its neighbours.",
    inputSchema: {
      type: 'object',
      properties: {
        shoot,
        marks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              frame: { type: 'string', description: 'Frame id or file name.' },
              decision: { type: 'string', enum: ['pick', 'reject', 'clear'] },
              note: { type: 'string', description: 'Why, in a sentence.' }
            },
            required: ['frame', 'decision']
          }
        }
      },
      required: ['shoot', 'marks']
    }
  }
]

export const CLAUDE_INSTRUCTIONS =
  'Sift is a photographer\'s culling app. You help cull a shoot: look scene by scene and burst by burst, keep the strongest frame of each moment, ' +
  "and propose picks and rejects with a short reason each. Your proposals never replace the photographer's own decisions. Sift's own suggestions and scores " +
  'come from on-device face, eye, focus and exposure checks and a model of this photographer\'s taste: use them as a guide, and trust your eye on expression and story.'

/** An MCP tool result. */
export interface ToolResult {
  content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[]
  isError?: boolean
}

/** Applies proposals to a shoot; returns the shoot and how many frames changed. Shared by the window and the main process. */
export function applyMarks<P extends { shots: Shot[] }>(project: P, marks: ClaudeMarkInput[], at = Date.now()): { project: P; changed: number } {
  const byId = new Map(marks.map((m) => [m.id, m]))
  let changed = 0
  const shots = project.shots.map((s) => {
    const m = byId.get(s.id)
    if (!m) return s
    changed++
    if (m.decision === 'clear') {
      const { claude: _c, ...rest } = s
      return rest
    }
    return { ...s, claude: { decision: m.decision, note: m.note, at } }
  })
  return { project: { ...project, shots }, changed }
}
