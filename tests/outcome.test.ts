import { describe, expect, it } from 'vitest'
import type { Analysis, Shot } from '../src/shared/types'
import { markSent } from '../src/shared/claudeTools'
import { groupShots } from '../src/renderer/src/analysis/grouping'
import { examplesOf } from '../src/renderer/src/analysis/learner'
import { finalDecision, outcomeOf } from '../src/renderer/src/analysis/outcome'
import { scoreAndSuggest } from '../src/renderer/src/analysis/scoring'
import { scorecardOf } from '../src/renderer/src/analysis/scorecard'

const color = { meanLuma: 0.45, p5: 0.05, p95: 0.9, clipLow: 0, clipHigh: 0, meanSat: 0.3, castWarm: 0, castTint: 0, palette: [] }
let n = 0
const shot = (patch: Partial<Shot> = {}): Shot => ({
  id: `s${++n}`, path: `/x/${n}.arw`, name: `${n}.arw`, time: n * 1000, width: 6000, height: 4000, decision: null, rating: 0,
  analysis: { sharpness: 400, hash: '0000000000000000', color, faces: [], shotType: 'detail' } as Analysis, ...patch
})

describe('what became of a decision in Lightroom', () => {
  const pick = shot({ decision: 'pick', sent: { rating: 0, label: 'Green', at: 1 } })
  const reject = shot({ decision: 'reject', sent: { rating: 0, label: 'Red', at: 1 } })

  it('confirms a pick rated up, and not one left as Sift wrote it', () => {
    expect(outcomeOf(pick, { rating: 4, label: 'Green' }, 9)).toEqual({ outcome: 'confirmed', rating: 4, label: 'Green', at: 9 })
    expect(outcomeOf(pick, { rating: 0, label: 'Green' })).toBeNull()
    // Stars Sift itself wrote at hand-off are not the photographer's.
    expect(outcomeOf({ ...pick, sent: { rating: 4, label: 'Green', at: 1 } }, { rating: 4, label: 'Green' })).toBeNull()
  })

  it('learns a pick labelled Red as dropped, and a reject rated or labelled Green as rescued', () => {
    expect(outcomeOf(pick, { rating: 0, label: 'Red' })?.outcome).toBe('dropped')
    expect(outcomeOf(reject, { rating: 2, label: 'Red' })?.outcome).toBe('rescued')
    expect(outcomeOf(reject, { rating: 0, label: 'Green' })?.outcome).toBe('rescued')
    expect(outcomeOf(reject, { rating: 0, label: 'Red' })).toBeNull()
  })

  it('makes the correction the final word, for the scorecard too', () => {
    const dropped = { ...pick, decidedBy: 'manual' as const, suggestedThen: 'pick' as const, later: { outcome: 'dropped' as const, rating: 0, label: 'Red', at: 1 } }
    expect(finalDecision(dropped)).toBe('reject')
    expect(scorecardOf([dropped]).frames.sift).toMatchObject({ keepers: 0, calls: 1, kept: 0 })
  })
})

describe('learning from what survived', () => {
  const burst = (): Shot[] => {
    const shots = scoreAndSuggest(groupShots([shot(), shot(), shot(), shot()], 120), { genre: 'other', balance: 0.5 })
    return shots.map((s, i) => ({ ...s, decision: i < 2 ? 'pick' : 'reject', decidedBy: 'manual' as const }))
  }

  it('counts a frame in the story double, unless the story holds nearly every pick', () => {
    const shots = burst()
    const plain = examplesOf(shots)
    expect(examplesOf(shots, new Set([shots[0].id]))[0].w).toBe(2 * plain[0].w)
    expect(examplesOf(shots, new Set([shots[0].id, shots[1].id]))[0].w).toBe(plain[0].w)
  })

  it('learns a later correction as the decision, at double weight', () => {
    const shots = burst()
    shots[1] = { ...shots[1], later: { outcome: 'dropped', rating: 0, label: 'Red', at: 1 } }
    const ex = examplesOf(shots)
    expect(ex[1]).toMatchObject({ y: 0, w: 2 })
  })
})

describe('hand-off record', () => {
  it('keeps what was written, except where writing failed', () => {
    const a = shot()
    const b = shot()
    const out = markSent({ shots: [a, b] }, [{ path: a.path, rating: 3, label: 'Green' }, { path: b.path, rating: 0, label: 'Red' }], [b.path], 7)
    expect(out.shots[0].sent).toEqual({ rating: 3, label: 'Green', at: 7 })
    expect(out.shots[1].sent).toBeUndefined()
  })
})
