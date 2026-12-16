import { describe, expect, it } from 'vitest'
import type { Score, Shot, Suggestion } from '../src/shared/types'
import { keepPerMoment } from '../src/renderer/src/analysis/scoring'
import { keepingOf, scorecardOf } from '../src/renderer/src/analysis/scorecard'

const color = { meanLuma: 0.45, p5: 0.05, p95: 0.9, clipLow: 0, clipHigh: 0, meanSat: 0.3, castWarm: 0, castTint: 0, palette: [] }
const shot = (id: string, patch: Partial<Shot> = {}, hash = '0000000000000000'): Shot => ({
  id, path: `/x/${id}.arw`, name: `${id}.arw`, time: 0, width: 6000, height: 4000, decision: null, rating: 0, sceneId: 1,
  analysis: { sharpness: 400, hash, color, faces: [], shotType: 'medium' }, ...patch
})
const score = (overall: number, patch: Partial<Score> = {}): Score =>
  ({ overall, craft: overall, moment: null, focus: 80, exposure: 90, faces: null, notes: [], momentNotes: [], tags: [], warnings: [], gem: false, ...patch }) as Score
const options = { genre: 'wedding' as const, balance: 0.5 }

function run(list: { shots: Shot[]; scores: Score[] }[], extra: object = {}, total = list.length) {
  const scores = new Map<string, Score>()
  const suggestion = new Map<string, Suggestion>()
  const moments = list.map(({ shots, scores: sc }) => {
    shots.forEach((s, i) => {
      scores.set(s.id, sc[i])
      suggestion.set(s.id, i === 0 ? 'pick' : 'reject')
    })
    return { best: shots[0], ranked: shots }
  })
  keepPerMoment(moments, total, scores, suggestion, { ...options, ...extra })
  return { scores, suggestion }
}

describe('a second keeper from one burst', () => {
  const burst = () => ({
    shots: [shot('a', { stackId: 1 }), shot('b', { stackId: 1, time: 1000 })],
    scores: [score(80, { emotion: { name: 'joy', intensity: 0.7 } }), score(75, { emotion: { name: 'tenderness', intensity: 0.6 } })]
  })

  it('is suggested when the second frame is a different picture', () => {
    const { suggestion, scores } = run([burst()])
    expect(suggestion.get('b')).toBe('pick')
    expect(scores.get('b')!.momentNotes[0]).toMatch(/second keeper.*tenderness/)
  })

  it('is not suggested to someone who rarely keeps two', () => {
    expect(run([burst()], { keeping: { rate: 0.95, twice: 0.03, moments: 100 } }).suggestion.get('b')).toBe('reject')
  })

  it('is not suggested when the frames show the same thing', () => {
    const same = { shots: [shot('a', { stackId: 1 }), shot('b', { stackId: 1 })], scores: [score(80), score(78)] }
    expect(run([same]).suggestion.get('b')).toBe('reject')
  })
})

describe('the same moment shot again', () => {
  it('keeps the stronger burst and offers the other as an alternate', () => {
    const { suggestion, scores } = run([
      { shots: [shot('weak', { stackId: 1, time: 0 })], scores: [score(60)] },
      { shots: [shot('strong', { stackId: 2, time: 60_000 })], scores: [score(85)] }
    ])
    expect(suggestion.get('strong')).toBe('pick')
    expect(suggestion.get('weak')).toBe('alternate')
    expect(scores.get('weak')!.momentNotes[0]).toMatch(/strong\.arw/)
  })

  it('leaves alone bursts with a different framing, scene or people', () => {
    const { suggestion } = run([
      { shots: [shot('a', { stackId: 1 })], scores: [score(60)] },
      { shots: [shot('b', { stackId: 2 }, 'ffffffffffffffff')], scores: [score(85)] },
      { shots: [shot('c', { stackId: 3, sceneId: 2 })], scores: [score(70)] },
      { shots: [shot('d', { stackId: 4, people: ['anna'] })], scores: [score(65)] }
    ])
    expect([...suggestion.values()].filter((s) => s === 'pick')).toHaveLength(4)
  })

  it('leaves alone a new pose against the same backdrop', () => {
    const face = (x: number) => ({ x, y: 0.2, w: 0.15, h: 0.25, blink: 0, smile: 0.2, sharpness: 400, skinHue: 22, skinSat: 0.4 })
    const posed = (id: string, stackId: number, x: number) => shot(id, { stackId, analysis: { sharpness: 400, hash: '0000000000000000', color, faces: [face(x)], shotType: 'medium' } })
    const { suggestion } = run([
      { shots: [posed('left', 1, 0.2)], scores: [score(60)] },
      { shots: [posed('right', 2, 0.6)], scores: [score(85)] }
    ])
    expect(suggestion.get('left')).toBe('pick')
  })
})

describe("the photographer's usual share of moments", () => {
  const ten = () =>
    Array.from({ length: 10 }, (_, i) => ({ shots: [shot(`m${i}`, { stackId: i, sceneId: i })], scores: [score(50 + i, i === 0 ? { must: true } : {})] }))

  it('suggests only that share, strongest first, and always the must-have chapters', () => {
    const { suggestion, scores } = run(ten(), { keeping: { rate: 0.3, twice: 0, moments: 100 } })
    const picks = [...suggestion].filter(([, s]) => s === 'pick').map(([id]) => id)
    expect(picks.sort()).toEqual(['m0', 'm8', 'm9'])
    expect(suggestion.get('m5')).toBe('alternate')
    expect(scores.get('m5')!.momentNotes[0]).toMatch(/30% of moments/)
  })

  it('counts every burst of the shoot, also those with no clean frame', () => {
    const picks = [...run(ten(), { keeping: { rate: 0.3, twice: 0, moments: 100 } }, 20).suggestion.values()].filter((s) => s === 'pick')
    expect(picks).toHaveLength(6)
  })

  it('does nothing until the keep rate is known', () => {
    expect([...run(ten()).suggestion.values()].every((s) => s === 'pick')).toBe(true)
  })
})

describe('keep rate from past culls', () => {
  it('is learned from decided bursts, with how often two are kept', () => {
    const shots: Shot[] = []
    for (let i = 0; i < 80; i++) {
      shots.push(shot(`a${i}`, { stackId: i, decision: i % 4 === 0 ? 'pick' : 'reject', decidedBy: 'manual' }))
      shots.push(shot(`b${i}`, { stackId: i, decision: i % 8 === 0 ? 'pick' : null }))
    }
    const card = scorecardOf(shots)
    expect(card.keeping).toEqual({ moments: 80, kept: 20, twice: 10 })
    expect(keepingOf([card])).toEqual({ rate: 0.25, twice: 0.5, moments: 80 })
    expect(keepingOf([{ ...card, keeping: { moments: 20, kept: 5, twice: 0 } }])).toBeUndefined()
  })
})
