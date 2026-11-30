import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { ExifTool } from 'exiftool-vendored'
import type { Analysis, DevelopInfo, Shot } from '@shared/types'
import { chooseAnchor, ev100, jobsFor, matchFrame, planMatch, shutterSeconds } from '../src/renderer/src/analysis/match'
import { applyMatch, readDevelop, sidecarOf, undoMatch } from '../src/main/develop'

function analysis(meanLuma: number, extra: Partial<Analysis['color']> = {}, faces = 1, shotType: Analysis['shotType'] = 'medium'): Analysis {
  return {
    sharpness: 1,
    hash: '0',
    shotType,
    faces: Array.from({ length: faces }, () => ({ x: 0, y: 0, w: 0.1, h: 0.1, blink: 0, smile: 0, sharpness: 1, skinHue: 20, skinSat: 0.4 })),
    color: { meanLuma, p5: 0.05, p95: 0.9, clipLow: 0, clipHigh: 0, meanSat: 0.3, castWarm: 0, castTint: 0, palette: [], ...extra }
  }
}
let n = 0
function shot(meanLuma: number, settings: Partial<Shot> = {}, extra: Partial<Analysis['color']> = {}, sceneId = 1): Shot {
  n++
  return { id: `s${n}`, path: `/shoot/IMG_${n}.ARW`, name: `IMG_${n}.ARW`, time: n * 1000, width: 1, height: 1, decision: 'pick', rating: 0, sceneId, iso: 400, shutter: '1/250', aperture: 2.8, analysis: analysis(meanLuma, extra), ...settings }
}

describe('camera settings', () => {
  it('reads shutter times in the forms exiftool gives', () => {
    expect(shutterSeconds('1/250')).toBeCloseTo(0.004)
    expect(shutterSeconds('0.5')).toBe(0.5)
    expect(shutterSeconds('2')).toBe(2)
    expect(shutterSeconds(undefined)).toBeNull()
    expect(shutterSeconds('abc')).toBeNull()
  })
  it('one stop more light lowers the exposure value by one', () => {
    const a = ev100({ iso: 100, shutter: '1/250', aperture: 4 })!
    expect(ev100({ iso: 200, shutter: '1/250', aperture: 4 })! - a).toBeCloseTo(-1)
    expect(ev100({ iso: 100, shutter: '1/125', aperture: 4 })! - a).toBeCloseTo(-1)
    expect(ev100({ iso: 100, shutter: '1/250' })).toBeNull()
  })
})

describe('matching a frame to its anchor', () => {
  it('leaves brightness alone when the camera settings are the same', () => {
    const m = matchFrame(shot(0.45), shot(0.3))
    expect(m.exposure).toBe(0)
    expect(m.reason).toMatch(/Same camera settings/)
  })

  it('evens out a frame the camera exposed differently', () => {
    // Auto exposure gave this frame a stop more light, and it came out brighter.
    const anchor = shot(0.4)
    const bright = shot(Math.pow(Math.pow(0.4, 2.2) * 2, 1 / 2.2), { shutter: '1/125' })
    const m = matchFrame(anchor, bright)
    expect(m.exposure).toBeLessThan(-0.5)
    expect(m.exposure).toBeGreaterThan(-1)
    expect(m.reason).toMatch(/darkened/)
  })

  it('does not "fix" a frame whose settings and brightness disagree: the light changed', () => {
    // Less light let in, yet brighter: the scene itself got brighter.
    const m = matchFrame(shot(0.3), shot(0.5, { shutter: '1/1000' }))
    expect(m.exposure).toBe(0)
    expect(m.flag).toMatch(/light/)
  })

  it('never moves a frame more than one and a half stops', () => {
    const m = matchFrame(shot(0.6), shot(0.02, { shutter: '1/8000' }))
    expect(Math.abs(m.exposure)).toBeLessThanOrEqual(1.5)
  })

  it('flags a change of light colour and of skin hue', () => {
    const anchor = shot(0.4)
    const warm = shot(0.4, {}, { castWarm: 0.12 })
    warm.analysis!.faces[0].skinHue = 45
    const m = matchFrame(anchor, warm)
    expect(m.flag).toMatch(/warmer/)
    expect(m.flag).toMatch(/Skin/)
  })

  it('trusts no brightness reading over blown highlights', () => {
    const m = matchFrame(shot(0.4), shot(0.7, { shutter: '1/60' }, { clipHigh: 0.2 }))
    expect(m.exposure).toBe(0)
    expect(m.flag).toMatch(/by eye/)
  })
})

describe('planning a shoot', () => {
  it('anchors each scene on its most typical frame', () => {
    const a = shot(0.2)
    const b = shot(0.42)
    const c = shot(0.45)
    const d = shot(0.8)
    expect([b.id, c.id]).toContain(chooseAnchor([a, b, c, d]))
  })

  it('makes one plan per scene, in time order, and keeps an anchor chosen by hand', () => {
    const one = [shot(0.4, {}, {}, 1), shot(0.4, {}, {}, 1)]
    const two = [shot(0.4, {}, {}, 2), shot(0.4, {}, {}, 2), shot(0.4, {}, {}, 2)]
    const plans = planMatch([...two, ...one], { 2: two[2].id })
    expect(plans.map((p) => p.sceneId)).toEqual([1, 2])
    expect(plans[1].anchorId).toBe(two[2].id)
    expect(plans[1].frames).toHaveLength(2)
  })
})

describe('turning a plan into sidecar writes', () => {
  const dev = (path: string, edited: boolean, exposure: number | null = null): DevelopInfo => ({ path, edited, exposure, whiteBalance: edited ? 'Custom' : null, temperature: null, tint: null })
  const anchor = shot(0.4)
  const brighter = shot(0.6, { shutter: '1/60' })
  const same = shot(0.4)
  const mine = shot(0.4)
  const shots = new Map([anchor, brighter, same, mine].map((s) => [s.id, s]))
  const plan = planMatch([anchor, brighter, same, mine], { 1: anchor.id })[0]

  it('copies an edited anchor to the scene, white balance included, with exposure on top of the anchor’s', () => {
    const develop = new Map([dev(anchor.path, true, 0.3), dev(mine.path, true)].map((d) => [d.path, d]))
    const r = jobsFor(plan, shots, develop, null, new Set())
    expect(r.source.kind).toBe('anchor')
    expect(r.ownEdits).toEqual([mine.id])
    const b = r.jobs.find((j) => j.path === brighter.path)!
    expect(b.from).toBe(anchor.path)
    expect(b.keepWhiteBalance).toBe(false)
    expect(b.exposure).toBeLessThan(0.3)
    expect(r.jobs.find((j) => j.path === same.path)!.exposure).toBeCloseTo(0.3)
    expect(r.jobs.some((j) => j.path === anchor.path)).toBe(false)
  })

  it('falls back to a master look with white balance as shot, the anchor included', () => {
    const master = '/other/IMG_9.ARW'
    const develop = new Map([dev(master, true, 0.5)].map((d) => [d.path, d]))
    const r = jobsFor(plan, shots, develop, master, new Set())
    expect(r.source.kind).toBe('master')
    expect(r.jobs.every((j) => j.keepWhiteBalance && j.from === master)).toBe(true)
    expect(r.jobs.find((j) => j.path === anchor.path)!.exposure).toBeCloseTo(0.5)
  })

  it('without any edit, writes only the frames whose brightness changes', () => {
    const r = jobsFor(plan, shots, new Map(), null, new Set())
    expect(r.source.kind).toBe('exposure')
    expect(r.jobs.map((j) => j.path)).toEqual([brighter.path])
    expect(r.jobs[0].from).toBeNull()
  })

  it('may rewrite what Sift itself wrote before, but not the photographer’s own edits', () => {
    const develop = new Map([dev(anchor.path, true, 0), dev(mine.path, true)].map((d) => [d.path, d]))
    const r = jobsFor(plan, shots, develop, null, new Set([mine.path]))
    expect(r.ownEdits).toEqual([])
    expect(r.jobs.some((j) => j.path === mine.path)).toBe(true)
  })
})

describe('writing sidecars', () => {
  const et = new ExifTool({ maxProcs: 1 })
  let dir = ''
  let backups = ''
  afterAll(() => et.end())
  beforeEach(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'sift-match-'))
    backups = join(dir, 'backups')
    for (const f of ['A.ARW', 'B.ARW', 'C.ARW']) await fs.writeFile(join(dir, f), 'raw')
    // The anchor, as Lightroom saves it: a look, white balance, a crop and a healing spot.
    await et.write(
      sidecarOf(join(dir, 'A.ARW')),
      { 'XMP-crs:ProcessVersion': '11.0', 'XMP-crs:Exposure2012': '+0.40', 'XMP-crs:WhiteBalance': 'Custom', 'XMP-crs:ColorTemperature': 5200, 'XMP-crs:Tint': 6, 'XMP-crs:Contrast2012': 20, 'XMP-crs:HasCrop': 'True', 'XMP-crs:CropTop': 0.1, 'XMP-crs:ToneCurvePV2012': ['0, 10', '128, 135', '255, 245'] } as never,
      { writeArgs: ['-overwrite_original'] }
    )
    // B was rated in an earlier hand-off; C has no sidecar yet.
    await et.write(sidecarOf(join(dir, 'B.ARW')), { 'XMP-xmp:Rating': 4, 'XMP-xmp:Label': 'Green' } as never, { writeArgs: ['-overwrite_original'] })
  }, 30_000)

  it('reads which photos carry develop settings', async () => {
    const info = await readDevelop(et, ['A', 'B', 'C'].map((x) => join(dir, `${x}.ARW`)))
    expect(info.map((i) => i.edited)).toEqual([true, false, false])
    expect(info[0].exposure).toBeCloseTo(0.4)
    expect(info[0].temperature).toBe(5200)
  }, 30_000)

  it('copies the look but not the crop, keeps ratings, and undoes cleanly', async () => {
    const a = join(dir, 'A.ARW')
    const b = join(dir, 'B.ARW')
    const c = join(dir, 'C.ARW')
    const before = await fs.readFile(sidecarOf(b), 'utf8')
    const r = await applyMatch(et, backups, 'run1', [
      { path: b, from: a, keepWhiteBalance: false, exposure: 0.15 },
      { path: c, from: a, keepWhiteBalance: true, exposure: 0.4 }
    ])
    expect(r).toEqual({ written: 2, failed: [] })
    const tb = (await et.readRaw(sidecarOf(b), { readArgs: ['-XMP:all', '-j'] })) as Record<string, unknown>
    expect(tb.Rating).toBe(4)
    expect(tb.Label).toBe('Green')
    expect(tb.Contrast2012).toBe(20)
    expect(tb.ColorTemperature).toBe(5200)
    expect(tb.Exposure2012).toBeCloseTo(0.15)
    expect(tb.ToneCurvePV2012).toEqual(['0, 10', '128, 135', '255, 245'])
    expect(tb.CropTop).toBeUndefined()
    expect(tb.HasCrop).toBeUndefined()
    const tc = (await et.readRaw(sidecarOf(c), { readArgs: ['-XMP:all', '-j'] })) as Record<string, unknown>
    expect(tc.WhiteBalance).toBe('As Shot')
    expect(tc.ColorTemperature).toBeUndefined()

    const u = await undoMatch(et, backups, 'run1')
    expect(u.failed).toEqual([])
    expect(await fs.readFile(sidecarOf(b), 'utf8')).toBe(before)
    await expect(fs.access(sidecarOf(c))).rejects.toThrow()
  }, 30_000)

  it('writes exposure alone with a process version, and never touches a JPEG', async () => {
    const c = join(dir, 'C.ARW')
    const jpg = join(dir, 'D.jpg')
    await fs.writeFile(jpg, 'jpeg')
    const r = await applyMatch(et, backups, 'run2', [
      { path: c, from: null, keepWhiteBalance: false, exposure: -0.5 },
      { path: jpg, from: null, keepWhiteBalance: false, exposure: 0.5 }
    ])
    expect(r.written).toBe(1)
    expect(r.failed[0].path).toBe(jpg)
    const tc = (await et.readRaw(sidecarOf(c), { readArgs: ['-XMP-crs:all', '-j'] })) as Record<string, unknown>
    expect(tc.Exposure2012).toBeCloseTo(-0.5)
    expect(String(tc.ProcessVersion)).toMatch(/^11/)
    expect(await fs.readFile(jpg, 'utf8')).toBe('jpeg')
  }, 30_000)
})
