import type { ClaudeMarkInput, Project, Shot, XmpItem } from './types'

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
              note: { type: 'string', description: 'Why, in a sentence.' },
              unsure: { type: 'boolean', description: 'You are not sure: the photographer should look at it themselves. Sift lists these apart.' }
            },
            required: ['frame', 'decision']
          }
        }
      },
      required: ['shoot', 'marks']
    }
  }
]

CLAUDE_TOOLS.push(
  {
    name: 'open_shoot',
    description:
      "Opens a shoot in Sift's window, so its frames get scores and the photographer sees it. The window leaves the shoot that was open (its decisions are kept). Not while an import is running.",
    inputSchema: { type: 'object', properties: { shoot }, required: ['shoot'] }
  },
  {
    name: 'import_folder',
    description:
      "Imports a folder of photos (and its subfolders) into a new shoot, or adds it to an existing one, and opens it. Sift reads each frame on this computer: faces, eyes, focus, exposure, scenes and bursts. It runs in the background; call progress until it is done, then work through the shoot. Originals are never changed.",
    inputSchema: {
      type: 'object',
      properties: {
        folder: { type: 'string', description: 'The full path of the folder on this computer, as the photographer gave it.' },
        name: { type: 'string', description: 'Name for a new shoot. Default: the folder name.' },
        style: { type: 'string', description: "One of the photographer's shoot styles by name (progress lists them); it sets the genre and story plan." },
        shoot: { type: 'string', description: 'Add to this existing shoot instead of making a new one.' }
      },
      required: ['folder']
    }
  },
  {
    name: 'reestimate',
    description:
      "Scores a culled shoot again with everything Sift knows today, and compares with the photographer's decisions: how often Sift's keeper is a frame they kept, then and now; moments where nothing was kept that Sift would now put forward; and kept frames it would now advise against. Opens the shoot. Needs some decisions.",
    inputSchema: { type: 'object', properties: { shoot }, required: ['shoot'] }
  },
  {
    name: 'progress',
    description: "What Sift is doing now: the open shoot, an import's progress, the closer read of likely keepers, and the photographer's shoot styles.",
    inputSchema: { type: 'object', properties: {} }
  }
)

CLAUDE_TOOLS.push(
  {
    name: 'set_brief',
    description:
      "Fills in a shoot's brief from what the photographer told you, so they need not type it: a one-line summary, what the shoot wants and avoids (as tags), client, what the client asked for, the intention, references, deliverables, how many images to deliver, deadline. Only the fields given change. Ask in a sentence or two, not a form.",
    inputSchema: {
      type: 'object',
      properties: {
        shoot,
        summary: { type: 'string', description: 'What this shoot is, in one line. The main field of the brief.' },
        client: { type: 'string' },
        clientAsk: { type: 'string', description: 'What the client asked for, in their words.' },
        intention: { type: 'string', description: 'What the photographer wants the work to say.' },
        want: { type: 'array', items: { type: 'string' }, description: "Tags for what this shoot is after: feelings, emotions and things, e.g. ['trust', 'surrender', 'pain']. A wanted emotion counts as good even when it usually reads as negative. Replaces the shoot's list; leave out to keep the style's." },
        avoid: { type: 'array', items: { type: 'string' }, description: "Tags for what counts against a frame, e.g. ['posed smile']. Replaces the shoot's list." },
        moodWords: { type: 'string', description: 'Older field: prefer want. Three to six words, comma-separated.' },
        references: { type: 'string', description: 'Colour direction, references, films, photographers.' },
        deliverables: { type: 'string' },
        targetCount: { type: 'number', description: 'How many final images to deliver; 0 if undecided.' },
        deadline: { type: 'string' }
      },
      required: ['shoot']
    }
  },
  {
    name: 'check_brief',
    description:
      'Checks the picks against the brief: the number of picks against the target, each story chapter and whether it has picks (must-have chapters first), scenes nothing was kept from, proposals still waiting, and frames you marked unsure.',
    inputSchema: { type: 'object', properties: { shoot }, required: ['shoot'] }
  },
  {
    name: 'photographer_taste',
    description:
      "What Sift has learned about this photographer: a scorecard of how often your own earlier proposals, Sift's suggestions and the in-app reads matched the calls they made by hand (with the frames where they overruled you), their taste model's self-check (how often it ranks their keeper first on bursts it never learned from, and how much say it has in suggestions), its leanings, and the briefing Claude gets before an editor's read (what their decisions have shown, where they went against Claude, mistakes they forgive). Read it before culling, and weigh the 'learned' figure in list_frames by it.",
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'add_note',
    description:
      'Leaves a note in the shoot for the photographer, shown in Sift: what you did, what you were unsure of and why, what to look at first. Use it at the end of a long or overnight cull.',
    inputSchema: { type: 'object', properties: { shoot, text: { type: 'string' } }, required: ['shoot', 'text'] }
  },
  {
    name: 'hand_off',
    description:
      "Writes the shoot's decisions to Lightroom: star ratings and colour labels (picks Green, rejects Red) in the XMP sidecars beside the RAW files; the RAW files are never changed. Only when the photographer has asked for it. Sift then asks them to allow it on screen, so it waits until they answer.",
    inputSchema: {
      type: 'object',
      properties: {
        shoot,
        includeRejects: { type: 'boolean', description: 'Also label rejects Red. Default true.' },
        startingStars: { type: 'boolean', description: 'Give picks the photographer has not rated a starting star rating from their scores. Default false.' }
      },
      required: ['shoot']
    }
  }
)

/** A starting star rating for a pick the photographer has not rated, from its overall score. */
export const starsFor = (overall: number): number => (overall >= 85 ? 5 : overall >= 75 ? 4 : overall >= 62 ? 3 : overall >= 48 ? 2 : 1)

export const CLAUDE_INSTRUCTIONS =
  'Sift is a photographer\'s culling app. You help cull a shoot: look scene by scene and burst by burst, keep the strongest frame of each moment, ' +
  "and propose picks and rejects with a short reason each. Your proposals never replace the photographer's own decisions. Sift's own suggestions and scores " +
  'come from on-device face, eye, focus and exposure checks and a model of this photographer\'s taste: use them as a guide, and trust your eye on expression and story. ' +
  'Open a shoot before judging it, so that scores are available, then read photographer_taste; opening, importing and re-estimating change what the photographer sees, so say what you are about to do. ' +
  'For an overnight cull: import_folder, wait with progress, then go scene by scene proposing picks and rejects (unsure where you hesitate), run check_brief, and finish with add_note. ' +
  'Never hand off unless the photographer asked for it.'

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
    return { ...s, claude: { decision: m.decision, note: m.note, unsure: m.unsure || undefined, at, afterDecision: s.decision !== null || undefined } }
  })
  return { project: { ...project, shots }, changed }
}

/** The picks measured against the brief and the story plan. */
export function briefCheck(project: Project): Record<string, unknown> {
  const { brief, shots } = project
  const picks = shots.filter((s) => s.decision === 'pick')
  const chapterOf = (s: Shot): string | undefined => s.chapter ?? s.read?.beat
  const plan = project.storyPlan ?? []
  const chapters = plan.map((b) => ({ chapter: b.name, must: !!b.must, frames: shots.filter((s) => chapterOf(s) === b.name).length, picks: picks.filter((s) => chapterOf(s) === b.name).length }))
  const scenes = new Map<number, Shot[]>()
  for (const s of shots) scenes.set(s.sceneId ?? 0, [...(scenes.get(s.sceneId ?? 0) ?? []), s])
  const target = brief.targetCount
  const gaps: string[] = []
  if (target && picks.length < target) gaps.push(`${target - picks.length} fewer picks than the ${target} to deliver`)
  if (target && picks.length > target * 1.15) gaps.push(`${picks.length - target} more picks than the ${target} to deliver`)
  for (const c of chapters) if (c.must && c.picks === 0) gaps.push(`nothing picked from "${c.chapter}", a must-have chapter${c.frames ? '' : ' (no frames are assigned to it yet)'}`)
  const unkept = [...scenes].filter(([, list]) => list.length > 1 && !list.some((s) => s.decision === 'pick')).map(([scene]) => scene)
  return {
    picks: picks.length,
    target: target || 'not set',
    deliverables: brief.deliverables || 'not set',
    deadline: brief.deadline || 'not set',
    gaps,
    chapters: [...chapters].sort((a, b) => Number(b.must) - Number(a.must)),
    unassignedPicks: picks.filter((s) => !chapterOf(s)).length,
    scenesWithNoPick: unkept,
    undecided: shots.filter((s) => s.decision === null).length,
    proposalsWaiting: shots.filter((s) => s.claude && s.decision === null).length,
    unsure: shots.filter((s) => s.claude?.unsure).map((s) => s.name).slice(0, 40)
  }
}


/** Records on each frame what a hand-off wrote to its sidecar; frames whose sidecar could not be written are left alone. */
export function markSent<P extends { shots: Shot[] }>(project: P, items: XmpItem[], failed: string[] = [], at = Date.now()): P {
  const skip = new Set(failed)
  const byPath = new Map(items.filter((i) => !skip.has(i.path)).map((i) => [i.path, i]))
  return { ...project, shots: project.shots.map((s) => (byPath.has(s.path) ? { ...s, sent: { rating: byPath.get(s.path)!.rating, label: byPath.get(s.path)!.label, at } } : s)) }
}
