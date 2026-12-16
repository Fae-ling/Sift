import { describe, expect, it } from 'vitest'
import type { Analysis, Shot } from '../src/shared/types'
import { DEFAULT_RULE, fitRule, groupShots, pairKey, sameMoment, type BurstJudgement, type PairLook } from '../src/renderer/src/analysis/grouping'

const color = (meanLuma = 0.45) => ({ meanLuma, p5: 0.05, p95: 0.9, clipLow: 0, clipHigh: 0, meanSat: 0.3, castWarm: 0, castTint: 0, palette: [] })
const face = { x: 0.4, y: 0.2, w: 0.2, h: 0.3, blink: 0, smile: 0.2, sharpness: 400, skinHue: 22, skinSat: 0.4 }
let n = 0
const shot = (t: number, hash: string, faces = 1, luma = 0.45): Shot => ({
  id: `s${++n}`, path: `/x/${n}.arw`, name: `${n}.arw`, time: t * 1000, width: 6000, height: 4000, decision: null, rating: 0,
  analysis: { sharpness: 400, hash, color: color(luma), faces: Array.from({ length: faces }, () => face), shotType: 'medium' } as Analysis
})
// 20 of 64 bits apart: too far for the old rule.
const A = '0000000000000000'
const PANNED = '00000000000fffff'

describe('which frames are one moment', () => {
  it('keeps a fast pan or zoom inside one burst', () => {
    const out = groupShots([shot(0, A), shot(0.5, PANNED)], 120)
    expect(out[0].stackId).toBe(out[1].stackId)
  })

  it('does not join a slow, different framing, or one where the light changed', () => {
    expect(new Set(groupShots([shot(0, A), shot(6, PANNED)], 120).map((s) => s.stackId)).size).toBe(2)
    expect(new Set(groupShots([shot(0, A, 1, 0.3), shot(0.5, PANNED, 1, 0.6)], 120).map((s) => s.stackId)).size).toBe(2)
  })

  it('splits alike frames taken slowly when people came or went', () => {
    expect(new Set(groupShots([shot(0, A, 1), shot(12, A, 2)], 120).map((s) => s.stackId)).size).toBe(2)
    expect(new Set(groupShots([shot(0, A, 1), shot(12, A, 1)], 120).map((s) => s.stackId)).size).toBe(1)
  })

  it('keeps a pair the photographer split or joined as they left it', () => {
    const a = shot(0, A)
    const b = shot(1, A)
    const judged = new Map([[pairKey('p', a.id, b.id), false]])
    expect(new Set(groupShots([a, b], 120, {}, { projectId: 'p', judged }).map((s) => s.stackId)).size).toBe(2)
  })
})

describe('fitting the rule to splits and joins', () => {
  const look = (distance: number, gap: number): PairLook => ({ distance, gap, sameFaces: true, luma: 0 })
  const j = (distance: number, gap: number, same: boolean, i: number): BurstJudgement => ({ key: `k${i}`, look: look(distance, gap), same })

  it('keeps the defaults with too few corrections', () => {
    expect(fitRule([j(18, 5, true, 1)])).toEqual(DEFAULT_RULE)
  })

  it('moves the threshold to where the photographer draws the line', () => {
    // Someone who joins frames 16 to 18 bits apart taken seconds apart, and splits at 22.
    const js = [j(16, 4, true, 1), j(18, 5, true, 2), j(17, 3, true, 3), j(22, 4, false, 4), j(23, 5, false, 5), j(24, 6, false, 6)]
    const rule = fitRule(js)
    expect(js.every((x) => sameMoment(x.look, rule) === x.same)).toBe(true)
    expect(rule.maxDistance).toBeGreaterThanOrEqual(18)
    expect(rule.maxDistance).toBeLessThan(22)
  })
})
