import { describe, expect, it } from 'vitest'
import type { Analysis, Score, Shot } from '../src/shared/types'
import { closeCalls, COMPARE_FRAMES } from '../src/renderer/src/analysis/compare'
import { groupShots } from '../src/renderer/src/analysis/grouping'
import { scoreAndSuggest } from '../src/renderer/src/analysis/scoring'
import { scorecardOf } from '../src/renderer/src/analysis/scorecard'

const color = { meanLuma: 0.45, p5: 0.05, p95: 0.9, clipLow: 0, clipHigh: 0, meanSat: 0.3, castWarm: 0, castTint: 0, palette: [] }
const face = (over: Partial<Analysis['faces'][0]> = {}): Analysis['faces'][0] => ({ x: 0.4, y: 0.2, w: 0.2, h: 0.3, blink: 0.05, smile: 0.2, sharpness: 400, skinHue: 22, skinSat: 0.4, ...over })
let n = 0
const shot = (t: number, sharp: number, patch: Partial<Shot> = {}): Shot => ({
  id: `s${++n}`, path: `/x/${n}.arw`, name: `${n}.arw`, time: t * 1000, width: 6000, height: 4000, decision: null, rating: 0,
  analysis: { sharpness: sharp, hash: '0000000000000000', color, faces: [face({ sharpness: sharp })], shotType: 'medium' }, ...patch
})
const scored = (overalls: number[], patch: (i: number) => Partial<Shot> = () => ({})): Shot[] =>
  overalls.map((o, i) => ({ ...shot(i, 400), stackId: 1, score: { overall: o, warnings: [] } as unknown as Score, ...patch(i) }))

describe('close calls', () => {
  it('picks bursts whose best frames are within a few points, closest first', () => {
    const close = scored([80, 76, 40])
    const clear = scored([90, 50]).map((s) => ({ ...s, stackId: 2 }))
    const closer = scored([70, 69]).map((s) => ({ ...s, stackId: 3 }))
    const out = closeCalls([...close, ...clear, ...closer])
    expect(out.map((b) => b[0].stackId)).toEqual([3, 1])
    expect(out[1].map((s) => s.score!.overall)).toEqual([80, 76, 40])
  })

  it('also picks bursts where the rules and the learned taste disagree', () => {
    const split = scored([90, 60], (i) => ({ score: { overall: [90, 60][i], rules: [90, 60][i], learned: [20, 80][i], warnings: [] } as unknown as Score }))
    expect(closeCalls(split)).toHaveLength(1)
  })

  it('leaves out decided, already compared and single-frame bursts, and shows at most four frames', () => {
    expect(closeCalls(scored([80, 79], (i) => (i === 0 ? { decision: 'pick' } : {})))).toHaveLength(0)
    expect(closeCalls(scored([80, 79], (i) => (i === 0 ? { compare: { chosen: true, at: 1 } } : {})))).toHaveLength(0)
    expect(closeCalls(scored([80]))).toHaveLength(0)
    expect(closeCalls(scored([80, 79, 78, 77, 76, 75]))[0]).toHaveLength(COMPARE_FRAMES)
  })
})

describe("Claude's side-by-side choice", () => {
  it('tips a close call toward the frame Claude would keep, with its reason', () => {
    const a = shot(0, 420)
    const b = shot(1, 400, { compare: { chosen: true, note: 'her eyes are open and the laugh has just begun', at: 1 } })
    const out = scoreAndSuggest(groupShots([a, b], 120), { genre: 'wedding', balance: 0.5 })
    const chosen = out.find((s) => s.id === b.id)!
    expect(chosen.suggestion).toBe('pick')
    expect(chosen.score!.momentNotes[0]).toMatch(/side by side.*laugh has just begun/)
  })

  it('is counted on the scorecard against the choices made by hand', () => {
    const shots: Shot[] = [
      shot(0, 400, { stackId: 1, decision: 'pick', decidedBy: 'manual', compare: { chosen: true, at: 1 } }),
      shot(1, 400, { stackId: 1, decision: 'reject', decidedBy: 'manual', compare: { chosen: false, at: 1 } }),
      shot(2, 400, { stackId: 2, decision: 'reject', decidedBy: 'manual', compare: { chosen: true, at: 1, afterDecision: true } })
    ]
    expect(scorecardOf(shots).frames.compare).toEqual({ keepers: 1, found: 1, calls: 1, kept: 1, decided: 2, agreed: 2 })
  })
})
