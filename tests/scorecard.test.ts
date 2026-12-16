import { describe, expect, it } from 'vitest'
import type { Shot } from '../src/shared/types'
import { scorecardOf, totalOf } from '../src/renderer/src/analysis/scorecard'
import { applyMarks } from '../src/shared/claudeTools'

const shot = (id: string, patch: Partial<Shot> = {}): Shot => ({ id, path: `C:/s/${id}.CR3`, name: `${id}.CR3`, time: 0, width: 6000, height: 4000, decision: null, rating: 0, ...patch })

describe('scorecard', () => {
  const shots: Shot[] = [
    // Burst 1: Sift suggested f1, the photographer kept f2 by hand; Claude proposed f2.
    shot('f1', { stackId: 1, decision: 'reject', decidedBy: 'manual', suggestedThen: 'pick', claude: { decision: 'reject', at: 1 } }),
    shot('f2', { stackId: 1, decision: 'pick', decidedBy: 'manual', suggestedThen: 'reject', claude: { decision: 'pick', at: 1, note: 'the laugh' } }),
    // Burst 2: accepted suggestion: left out.
    shot('f3', { stackId: 2, decision: 'pick', decidedBy: 'accepted', suggestedThen: 'pick', claude: { decision: 'pick', at: 1 } }),
    // Burst 3: chosen unprompted, Sift agrees; Claude proposed keeping but was overruled.
    shot('f4', { stackId: 3, decision: 'reject', decidedBy: 'manual', suggestedThen: 'reject', blind: true, claude: { decision: 'pick', at: 1, note: 'quiet look' } }),
    // Burst 4: a proposal made after the decision does not count for or against Claude.
    shot('f5', { stackId: 4, decision: 'pick', decidedBy: 'manual', suggestedThen: 'pick', claude: { decision: 'reject', at: 1, afterDecision: true } })
  ]
  const card = scorecardOf(shots, 7)

  it('counts only choices made by hand', () => {
    expect(card.hand).toBe(4)
    expect(card.unprompted).toBe(1)
  })

  it("measures Sift's suggestions as shown", () => {
    expect(card.frames.sift).toEqual({ keepers: 2, found: 1, calls: 2, kept: 1, decided: 4, agreed: 2 })
    expect(card.siftUnprompted).toMatchObject({ decided: 1, agreed: 1 })
  })

  it("measures Claude's proposals made before the decision, and lists where it was overruled", () => {
    expect(card.frames.claude).toEqual({ keepers: 1, found: 1, calls: 2, kept: 1, decided: 3, agreed: 2 })
    expect(card.claudeMisses).toEqual([{ frame: 'f4.CR3', proposed: 'pick', note: 'quiet look' }])
  })

  it('judges moments: kept something or nothing', () => {
    // Bursts 1, 3, 4 have hand decisions. Sift kept something in 1 (f1), nothing in 3, something in 4.
    expect(card.moments.sift).toMatchObject({ decided: 3, agreed: 3 })
  })

  it('adds up across shoots', () => {
    const total = totalOf([card, card])
    expect(total.hand).toBe(8)
    expect(total.frames.sift?.keepers).toBe(4)
  })
})

describe('Claude proposals after a decision', () => {
  it('are marked as such', () => {
    const p = { shots: [shot('f1', { decision: 'reject' }), shot('f2')] }
    const out = applyMarks(p, [{ id: 'f1', decision: 'pick' }, { id: 'f2', decision: 'pick' }], 5).project.shots
    expect(out[0].claude?.afterDecision).toBe(true)
    expect(out[1].claude?.afterDecision).toBeUndefined()
  })
})
