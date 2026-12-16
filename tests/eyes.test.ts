import { describe, expect, it } from 'vitest'
import type { Analysis, Shot } from '../src/shared/types'
import { SHAPES } from '../src/renderer/src/analysis/emotion'
import { groupShots } from '../src/renderer/src/analysis/grouping'
import { eyesOf, scoreAndSuggest } from '../src/renderer/src/analysis/scoring'

const color = { meanLuma: 0.45, p5: 0.05, p95: 0.9, clipLow: 0, clipHigh: 0, meanSat: 0.3, castWarm: 0, castTint: 0, palette: [] }
const shapes = (lookDown: number): number[] => SHAPES.map((n) => (n.startsWith('eyeLookDown') ? lookDown : 0))
const face = (over: Partial<Analysis['faces'][0]> = {}): Analysis['faces'][0] => ({ x: 0.4, y: 0.2, w: 0.2, h: 0.3, blink: 0.05, smile: 0.1, sharpness: 400, skinHue: 22, skinSat: 0.4, ...over })
let n = 0
const shot = (t: number, hash: string, faces: Analysis['faces'], shotType: Analysis['shotType'] = 'medium'): Shot => ({
  id: `s${++n}`, path: `/x/${n}.arw`, name: `${n}.arw`, time: t * 1000, width: 6000, height: 4000, decision: null, rating: 0,
  analysis: { sharpness: 400, hash, color, faces, shotType }
})

describe('eyes: open, shut or looking down', () => {
  it('reads open eyes as open', () => expect(eyesOf(face())).toBe('open'))

  it('tells a downward glance from a blink by the gap between the lids', () => {
    expect(eyesOf(face({ blink: 0.75, aperture: 0.16, shapes: shapes(60) }))).toBe('down')
    expect(eyesOf(face({ blink: 0.9, aperture: 0.04, shapes: shapes(60) }))).toBe('shut')
    // Lids apart but not looking down: a half-blink, still a flaw.
    expect(eyesOf(face({ blink: 0.75, aperture: 0.16, shapes: shapes(5) }))).toBe('shut')
  })

  it('falls back on the face model alone for frames measured before the lid gap was', () => {
    expect(eyesOf(face({ blink: 0.7, shapes: shapes(70) }))).toBe('down')
    expect(eyesOf(face({ blink: 0.95, shapes: shapes(70) }))).toBe('shut')
  })

  it('flags a glance apart from a blink, and does not make it a reject on its own', () => {
    const glance = shot(0, '0000000000000000', [face({ blink: 0.75, aperture: 0.16, shapes: shapes(60) })])
    const [out] = scoreAndSuggest(groupShots([glance], 120), { genre: 'portrait', balance: 0.5 })
    expect(out.score!.warnings).toContain('glance')
    expect(out.score!.warnings).not.toContain('blink')
    expect(out.suggestion).toBe('pick')
  })
})

describe('eye sharpness against like-sized faces', () => {
  it('does not call small faces soft because close-ups are crisper', () => {
    // Ten close-ups with very crisp eyes, ten wide frames whose small eyes measure lower but are as sharp as small eyes get.
    const close = Array.from({ length: 10 }, (_, i) => shot(i * 200, 'ffffffffffffffff', [face({ h: 0.45, w: 0.3, eyeSharpness: 900 })], 'close-up'))
    const wide = Array.from({ length: 10 }, (_, i) => shot(i * 200 + 100, '0000000000000000', [face({ h: 0.08, w: 0.05, eyeSharpness: 150 })], 'wide'))
    const out = scoreAndSuggest(groupShots([...close, ...wide], 100000), { genre: 'wedding', balance: 0.5 })
    expect(out.filter((s) => s.score!.warnings.includes('soft-face'))).toHaveLength(0)
    expect(out.find((s) => s.analysis!.shotType === 'wide')!.score!.eyes).toBeGreaterThan(90)
  })

  it('still calls a missed focus soft among frames like it', () => {
    const sharp = Array.from({ length: 9 }, (_, i) => shot(i * 200, '0000000000000000', [face({ eyeSharpness: 600 })]))
    const missed = shot(5000, 'ffffffffffffffff', [face({ eyeSharpness: 60 })])
    const out = scoreAndSuggest(groupShots([...sharp, missed], 100000), { genre: 'wedding', balance: 0.5 })
    expect(out.find((s) => s.id === missed.id)!.score!.warnings).toContain('soft-face')
  })
})
