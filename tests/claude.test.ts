import { describe, expect, it } from 'vitest'
import { applyMarks, briefCheck, CLAUDE_TOOLS } from '../src/shared/claudeTools'
import { callTool, handOffItems, type ClaudeSource } from '../src/main/claudeTools'
import { handle } from '../src/mcp/protocol'
import type { ClaudeAction, ClaudeMarkInput, Project, Shot } from '../src/shared/types'

const shot = (id: string, patch: Partial<Shot> = {}): Shot => ({ id, path: `C:/shoot/${id}.CR3`, name: `${id}.CR3`, time: 1_700_000_000_000 + Number(id.slice(1)) * 1000, width: 6000, height: 4000, decision: null, rating: 0, ...patch })

function fake(shots: Shot[], live: Shot[] | null = null, answer: unknown = { ok: true }): ClaudeSource & { project: Project; proposed: ClaudeMarkInput[][]; actions: ClaudeAction[] } {
  const project = { id: 'p1', name: 'Novak wedding', genre: 'wedding', brief: { client: 'Novak' }, shots, updatedAt: 1 } as unknown as Project
  const src = {
    project,
    proposed: [] as ClaudeMarkInput[][],
    actions: [] as ClaudeAction[],
    act: async (a: ClaudeAction) => (src.actions.push(a), answer),
    handOff: async (_p: Project, items: unknown[]) => (answer === null ? null : { written: items.length, failed: 0 }),
    listProjects: async () => [{ id: 'p1', name: 'Novak wedding', genre: 'wedding', client: 'Novak', updatedAt: 1, shotCount: shots.length, pickCount: 0 }] as never,
    loadProject: async () => src.project,
    liveShots: async () => live,
    image: async (_p: string, id: string) => (id === 'f1' ? Buffer.from('jpeg') : null),
    propose: async (_p: string, marks: ClaudeMarkInput[]) => {
      src.proposed.push(marks)
      src.project = applyMarks(src.project, marks).project
      return marks.length
    }
  }
  return src
}

const textOf = (r: Awaited<ReturnType<typeof callTool>>): string => (r.content[0] as { text: string }).text

describe('Claude tools', () => {
  const shots = [shot('f1', { sceneId: 1, stackId: 1, suggestion: 'pick' }), shot('f2', { sceneId: 1, stackId: 1, suggestion: 'reject', decision: 'reject' }), shot('f3', { sceneId: 2, stackId: 2 })]

  it('finds a shoot by id or by part of its name', async () => {
    expect(JSON.parse(textOf(await callTool(fake(shots), 'shoot_overview', { shoot: 'novak' }))).id).toBe('p1')
    const miss = await callTool(fake(shots), 'shoot_overview', { shoot: 'Dvorak' })
    expect(miss.isError).toBe(true)
  })

  it('sums up each scene and says when scores are missing', async () => {
    const o = JSON.parse(textOf(await callTool(fake(shots), 'shoot_overview', { shoot: 'p1' })))
    expect(o.scenes).toHaveLength(2)
    expect(o.scenes[0]).toMatchObject({ scene: 1, frames: 2, rejected: 1, undecided: 1, suggested: 1, bursts: 1 })
    expect(o.scores).toMatch(/not open/)
  })

  it('lists frames by filter, with scores from the open window', async () => {
    const live = shots.map((s) => ({ ...s, score: { overall: 81.4, craft: 70, moment: null, focus: 1, exposure: 1, faces: null, notes: ['sharp'], momentNotes: [], tags: [], warnings: ['blink'], gem: false } })) as Shot[]
    const r = JSON.parse(textOf(await callTool(fake(shots, live), 'list_frames', { shoot: 'p1', show: 'undecided' })))
    expect(r.total).toBe(2)
    expect(r.frames[0]).toMatchObject({ id: 'f1', score: 81, warnings: ['blink'], suggestion: 'pick' })
    expect(r.frames[0].moment).toBeUndefined()
  })

  it('shows pictures and caps how many at once', async () => {
    const r = await callTool(fake(shots), 'view_frames', { shoot: 'p1', frames: ['f1', 'f3.CR3'] })
    expect(r.content.map((c) => c.type)).toEqual(['text', 'image', 'text'])
    expect(textOf(r)).toContain('f1.CR3')
    const many = await callTool(fake(shots), 'view_frames', { shoot: 'p1', frames: ['f1', 'f2', 'f3', 'f1', 'f2'], size: 'large' })
    expect(many.isError).toBe(true)
  })

  it('records proposals by file name and refuses unknown frames or decisions', async () => {
    const src = fake(shots)
    await callTool(src, 'propose', { shoot: 'p1', marks: [{ frame: 'f3', decision: 'pick', note: 'best smile' }] })
    expect(src.project.shots[2].claude).toMatchObject({ decision: 'pick', note: 'best smile' })
    expect((await callTool(src, 'propose', { shoot: 'p1', marks: [{ frame: 'f9', decision: 'pick' }] })).isError).toBe(true)
    expect((await callTool(src, 'propose', { shoot: 'p1', marks: [{ frame: 'f1', decision: 'keep' }] })).isError).toBe(true)
    expect(src.proposed).toHaveLength(1)
  })
})

describe('Claude starting work', () => {
  const shots = [shot('f1')]
  it('passes the shoot it found to the window', async () => {
    const src = fake(shots)
    await callTool(src, 'reestimate', { shoot: 'novak' })
    await callTool(src, 'import_folder', { folder: 'D:/Shoots/Novak', shoot: 'p1', style: ' Wedding ' })
    expect(src.actions).toEqual([{ do: 'reestimate', projectId: 'p1' }, { do: 'import', folder: 'D:/Shoots/Novak', projectId: 'p1', name: undefined, style: 'Wedding' }])
  })
  it("turns the window's refusal, or its silence, into an error", async () => {
    const r = await callTool(fake(shots, null, { error: 'An import is running in Sift.' }), 'open_shoot', { shoot: 'p1' })
    expect(r).toMatchObject({ isError: true, content: [{ text: 'An import is running in Sift.' }] })
    expect((await callTool(fake(shots, null, null), 'progress')).isError).toBe(true)
    expect((await callTool(fake(shots), 'import_folder', {})).isError).toBe(true)
  })
})

describe('brief and hand-off', () => {
  it('sets only the brief fields given', async () => {
    const src = fake([shot('f1')])
    await callTool(src, 'set_brief', { shoot: 'p1', moodWords: ' warm, quiet ', targetCount: 80.4, colour: 'ignored' })
    expect(src.actions).toEqual([{ do: 'brief', projectId: 'p1', brief: { moodWords: 'warm, quiet', targetCount: 80 } }])
    expect((await callTool(src, 'set_brief', { shoot: 'p1' })).isError).toBe(true)
  })
  it('finds gaps against the target and the must-have chapters', () => {
    const shots = [
      shot('f1', { decision: 'pick', chapter: 'Vows', sceneId: 1 }),
      shot('f2', { decision: 'reject', sceneId: 2 }),
      shot('f3', { sceneId: 2, claude: { decision: 'pick', unsure: true, at: 1 } })
    ]
    const project = { shots, brief: { targetCount: 3, deliverables: '', deadline: '' }, storyPlan: [{ name: 'Vows', look: '' }, { name: 'First dance', look: '', must: true }] } as unknown as Project
    const r = briefCheck(project)
    expect(r.gaps).toEqual(['2 fewer picks than the 3 to deliver', 'nothing picked from "First dance", a must-have chapter (no frames are assigned to it yet)'])
    expect(r.scenesWithNoPick).toEqual([2])
    expect(r).toMatchObject({ proposalsWaiting: 1, unsure: ['f3.CR3'] })
  })
  it('hands off picks Green and rejects Red, with starting stars only when asked', async () => {
    const shots = [shot('f1', { decision: 'pick', score: { overall: 90 } as never }), shot('f2', { decision: 'reject' }), shot('f3')]
    expect(handOffItems(shots, true, true)).toEqual([{ path: 'C:/shoot/f1.CR3', rating: 5, label: 'Green' }, { path: 'C:/shoot/f2.CR3', rating: 0, label: 'Red' }])
    expect(handOffItems(shots, false, false)).toEqual([{ path: 'C:/shoot/f1.CR3', rating: 0, label: 'Green' }])
    expect(textOf(await callTool(fake(shots, null, null), 'hand_off', { shoot: 'p1' }))).toMatch(/did not allow/)
    expect((await callTool(fake([shot('f9')]), 'hand_off', { shoot: 'p1' })).isError).toBe(true)
  })
})

describe('What Claude sees of the app', () => {
  it("gives each frame the taste model's figure, key people and what it brings", async () => {
    const score = { overall: 80, craft: 70, moment: 85, warnings: [], notes: [], momentNotes: [], gem: false, learned: 91.4, rules: 72.2, learnedWhy: ['laughter'], keyPeople: ['Bride'], assets: ['laughter'], flaws: ['soft focus'], must: true, emotion: { name: 'joy', intensity: 0.8 } }
    const shots = [shot('f1', { sceneId: 1, stackId: 1, score: score as never })]
    const row = JSON.parse(textOf(await callTool(fake(shots, shots), 'list_frames', { shoot: 'Novak' }))).frames[0]
    expect(row).toMatchObject({ learned: 91, rules: 72, learnedWhy: ['laughter'], keyPeople: ['Bride'], brings: ['laughter'], against: ['soft focus'], mustHaveChapter: true, emotion: 'joy' })
  })
  it('shows the story plan and where colour matching stands', async () => {
    const src = fake([shot('f1', { sceneId: 1 })])
    src.project = { ...src.project, storyPlan: [{ name: 'Vows', look: 'hands', must: true }], colourMatch: { anchors: { 1: 'f1' }, master: null, runs: [{ id: 'r', at: 0, sceneIds: [1], paths: [], sample: true }] } } as Project
    const o = JSON.parse(textOf(await callTool(src, 'shoot_overview', { shoot: 'Novak' })))
    expect(o.storyPlan[0].name).toBe('Vows')
    expect(o.colourMatch).toMatchObject({ anchorsChosenByHand: 1, scenesMatched: [1], onlyTheSampleSoFar: true })
  })
  it("asks the window for the photographer's taste", async () => {
    const src = fake([])
    await callTool(src, 'photographer_taste')
    expect(src.actions).toEqual([{ do: 'taste' }])
  })
})

describe('applyMarks', () => {
  it("sets and clears proposals without touching the photographer's decision", () => {
    const p = { shots: [shot('f1', { decision: 'reject' }), shot('f2')] }
    const once = applyMarks(p, [{ id: 'f1', decision: 'pick' }], 5)
    expect(once.changed).toBe(1)
    expect(once.project.shots[0]).toMatchObject({ decision: 'reject', claude: { decision: 'pick', at: 5 } })
    const cleared = applyMarks(once.project, [{ id: 'f1', decision: 'clear' }])
    expect(cleared.project.shots[0].claude).toBeUndefined()
  })
})

describe('MCP protocol', () => {
  const ok = async (): Promise<never> => ({ content: [{ type: 'text', text: 'done' }] }) as never
  it('answers initialize and lists the tools', async () => {
    const init = (await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, ok, '1')) as { result: { protocolVersion: string } }
    expect(init.result.protocolVersion).toBe('2025-06-18')
    const list = (await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, ok, '1')) as { result: { tools: unknown[] } }
    expect(list.result.tools).toHaveLength(CLAUDE_TOOLS.length)
  })
  it('ignores notifications and says when Sift is closed', async () => {
    expect(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, ok, '1')).toBeNull()
    const down = (await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_shoots' } }, () => Promise.reject(new Error('ECONNREFUSED')), '1')) as { result: { isError: boolean } }
    expect(down.result.isError).toBe(true)
  })
})
