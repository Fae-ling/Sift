// Series colour matching: making the picks of one scene look like one series.
//
// The photographer edits one frame per scene (the anchor) in Lightroom, or one
// frame for the whole shoot (the master look). Sift then gives every other pick
// in the scene the same develop settings, so white balance, colour and tone are
// identical under the same light, and evens out brightness frame by frame where
// the camera exposed them differently. Only measured, explainable corrections are
// made: anything that looks like a change of light is flagged, not "fixed".
//
// Everything here is pure: measurements in, a plan out. Writing the plan into
// XMP sidecars happens in the main process (src/main/develop.ts).

import type { DevelopInfo, MatchJob, Shot } from '@shared/types'

export type { DevelopInfo, MatchJob }

/** Corrections smaller than this (in stops) are not worth writing. */
export const MIN_STEP = 0.1
/** Never move a frame by more than this many stops: beyond it something else is going on. */
export const MAX_STEP = 1.5
/** Share of the measured difference that is corrected. Previews and content make it noisy, so err on the gentle side. */
export const DAMPING = 0.75
/** Camera settings closer than this (in stops) count as the same exposure. */
const SAME_SETTINGS = 0.17
/** Neutral-cast difference (as colorStats measures it) that suggests a different light. */
const CAST_LIMIT = 0.08
/** Skin hue difference (degrees) that suggests a different light. */
const SKIN_LIMIT = 15
/** Blown highlights above this share make the brightness reading unreliable. */
const CLIP_LIMIT = 0.08

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const round = (v: number, step = 0.05): number => Math.round(v / step) * step
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Shutter time in seconds from "1/250", "0.5", "2" or "2s". */
export function shutterSeconds(shutter: string | undefined): number | null {
  if (!shutter) return null
  const m = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/.exec(shutter)
  const v = m ? Number(m[1]) / Number(m[2]) : parseFloat(shutter)
  return Number.isFinite(v) && v > 0 ? v : null
}

/**
 * Exposure value at ISO 100 implied by the camera settings: higher means less
 * light let in. Two frames of the same light with the same value look equally
 * bright straight out of the camera. null when a setting is missing.
 */
export function ev100(shot: Pick<Shot, 'iso' | 'shutter' | 'aperture'>): number | null {
  const t = shutterSeconds(shot.shutter)
  if (!t || !shot.aperture || !shot.iso) return null
  return Math.log2((shot.aperture * shot.aperture) / t) - Math.log2(shot.iso / 100)
}

/** Mean brightness of the preview in linear light (stops can be measured on it). */
const linear = (meanLuma: number): number => Math.pow(clamp(meanLuma, 0.005, 1), 2.2)

/** Mean skin hue of the faces in a frame, or null. */
function skinHue(shot: Shot): number | null {
  const hues = (shot.analysis?.faces ?? []).map((f) => f.skinHue).filter((h): h is number => h != null)
  if (!hues.length) return null
  // Average on the circle: skin sits near 0/360 for some cameras.
  const x = hues.reduce((s, h) => s + Math.cos((h * Math.PI) / 180), 0)
  const y = hues.reduce((s, h) => s + Math.sin((h * Math.PI) / 180), 0)
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}
const hueGap = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

/**
 * The most typical frame of a scene, to anchor it: closest to the scene's median
 * brightness and colour, preferring frames with faces (skin is what a viewer
 * judges colour by) and, among equals, the stronger frame.
 */
export function chooseAnchor(shots: Shot[]): string | null {
  const measured = shots.filter((s) => s.analysis)
  if (!measured.length) return shots[0]?.id ?? null
  const luma = median(measured.map((s) => Math.log2(linear(s.analysis!.color.meanLuma))))
  const warm = median(measured.map((s) => s.analysis!.color.castWarm))
  const cost = (s: Shot): number => {
    const c = s.analysis!.color
    return (
      Math.abs(Math.log2(linear(c.meanLuma)) - luma) +
      Math.abs(c.castWarm - warm) * 10 +
      c.clipHigh * 10 +
      (s.analysis!.faces.length ? 0 : 0.5) -
      (s.score?.overall ?? 50) / 400
    )
  }
  return [...measured].sort((a, b) => cost(a) - cost(b))[0].id
}

export interface FrameMatch {
  shotId: string
  /** Stops to add to the anchor's exposure for this frame. 0 = same as the anchor. */
  exposure: number
  /** Why, in a sentence. */
  reason: string
  /** Something worth a look by eye: the light may have changed, or the reading is unreliable. */
  flag?: string
}

/** How one frame should differ from its scene's anchor, and why. */
export function matchFrame(anchor: Shot, shot: Shot): FrameMatch {
  const a = anchor.analysis?.color
  const c = shot.analysis?.color
  if (!a || !c) return { shotId: shot.id, exposure: 0, reason: 'Not measured, so given the anchor’s settings unchanged.' }
  const flags: string[] = []
  const warmGap = c.castWarm - a.castWarm
  if (Math.abs(warmGap) > CAST_LIMIT) flags.push(`The light reads ${warmGap > 0 ? 'warmer' : 'cooler'} than in the anchor: one white balance may not suit both.`)
  const skinA = skinHue(anchor)
  const skinB = skinHue(shot)
  if (skinA != null && skinB != null && hueGap(skinA, skinB) > SKIN_LIMIT) flags.push(`Skin reads ${Math.round(hueGap(skinA, skinB))}° away in hue from the anchor’s.`)

  // Stops this frame needs to look as bright as the anchor, measured on the previews.
  const measured = Math.log2(linear(a.meanLuma) / linear(c.meanLuma))
  const evA = ev100(anchor)
  const evB = ev100(shot)
  const settingsGap = evA != null && evB != null ? evB - evA : null
  const flag = flags.length ? flags.join(' ') : undefined

  if (c.clipHigh > CLIP_LIMIT || a.clipHigh > CLIP_LIMIT) {
    return { shotId: shot.id, exposure: 0, reason: 'Brightness left as the anchor’s: blown highlights make the reading unreliable.', flag: [flag, 'Check its exposure by eye.'].filter(Boolean).join(' ') }
  }
  if (settingsGap != null && Math.abs(settingsGap) < SAME_SETTINGS) {
    return {
      shotId: shot.id,
      exposure: 0,
      reason: 'Same camera settings as the anchor, in the same scene: any difference in brightness is the subject, not the exposure.',
      flag: Math.abs(measured) > 1 ? [flag, 'It looks a lot brighter or darker than the anchor all the same: the light may have changed.'].filter(Boolean).join(' ') : flag
    }
  }
  // The camera gave this frame less light (settingsGap > 0) yet it looks brighter, or the reverse:
  // the scene itself changed, and evening it out would be wrong.
  if (settingsGap != null && Math.abs(settingsGap) > 0.3 && Math.sign(settingsGap) !== Math.sign(measured) && Math.abs(measured) > MIN_STEP) {
    return { shotId: shot.id, exposure: 0, reason: 'Brightness left as the anchor’s: the camera settings and the picture disagree, so the light or the subject changed.', flag: flag ?? 'The light may have changed.' }
  }
  const differentFraming = anchor.analysis!.shotType !== shot.analysis!.shotType && (anchor.analysis!.shotType === 'detail' || shot.analysis!.shotType === 'detail' || anchor.analysis!.shotType === 'wide' || shot.analysis!.shotType === 'wide')
  const share = differentFraming ? DAMPING / 2 : DAMPING
  let exposure = round(clamp(measured * share, -MAX_STEP, MAX_STEP))
  if (Math.abs(exposure) < MIN_STEP) exposure = 0
  const said =
    settingsGap != null
      ? `The camera let in ${Math.abs(settingsGap).toFixed(1)} stops ${settingsGap < 0 ? 'more' : 'less'} light than for the anchor`
      : 'It is brighter or darker than the anchor'
  const reason =
    exposure === 0
      ? 'Within a tenth of a stop of the anchor: brightness left as the anchor’s.'
      : `${said}; ${exposure > 0 ? 'brightened' : 'darkened'} by ${Math.abs(exposure).toFixed(2)} stops to match${differentFraming ? ' (gently: the framing differs, which changes brightness by itself)' : ''}.`
  return { shotId: shot.id, exposure, reason, flag }
}

export interface ScenePlan {
  sceneId: number
  anchorId: string
  /** Every pick of the scene except the anchor. */
  frames: FrameMatch[]
}

/** Groups the picks by scene, chooses (or keeps) an anchor for each, and works out how every other pick differs. */
export function planMatch(picks: Shot[], anchors: Record<number, string> = {}): ScenePlan[] {
  const byScene = new Map<number, Shot[]>()
  for (const s of [...picks].sort((a, b) => a.time - b.time)) {
    const id = s.sceneId ?? 0
    byScene.set(id, [...(byScene.get(id) ?? []), s])
  }
  const out: ScenePlan[] = []
  for (const [sceneId, shots] of [...byScene].sort((a, b) => a[1][0].time - b[1][0].time)) {
    const chosen = anchors[sceneId]
    const anchorId = chosen && shots.some((s) => s.id === chosen) ? chosen : chooseAnchor(shots)
    if (!anchorId) continue
    const anchor = shots.find((s) => s.id === anchorId)!
    out.push({ sceneId, anchorId, frames: shots.filter((s) => s.id !== anchorId).map((s) => matchFrame(anchor, s)) })
  }
  return out
}

/** Where a scene's settings come from. */
export type Source = { kind: 'anchor'; path: string } | { kind: 'master'; path: string } | { kind: 'exposure' }

export interface SceneJobs {
  sceneId: number
  source: Source
  jobs: MatchJob[]
  /** Picks left alone because they already carry the photographer's own edits. */
  ownEdits: string[]
}

/**
 * Turns a scene plan into sidecar writes. The anchor's own edit wins; without it,
 * a master look is used with white balance as shot; without that, only the
 * brightness is evened out. Picks the photographer has already edited are never
 * overwritten, unless Sift itself wrote those settings (`ours`).
 */
export function jobsFor(
  plan: ScenePlan,
  shots: Map<string, Shot>,
  develop: Map<string, DevelopInfo>,
  master: string | null,
  ours: Set<string>
): SceneJobs {
  const anchor = shots.get(plan.anchorId)!
  const anchorDev = develop.get(anchor.path)
  const anchorEdited = !!anchorDev?.edited && !ours.has(anchor.path)
  const masterDev = master ? develop.get(master) : undefined
  const source: Source = anchorEdited
    ? { kind: 'anchor', path: anchor.path }
    : master && masterDev?.edited
      ? { kind: 'master', path: master }
      : { kind: 'exposure' }
  const base = source.kind === 'anchor' ? (anchorDev?.exposure ?? 0) : source.kind === 'master' ? (masterDev?.exposure ?? 0) : 0
  const from = source.kind === 'exposure' ? null : source.path
  const keepWhiteBalance = source.kind === 'master'
  const ownEdits: string[] = []
  const jobs: MatchJob[] = []
  const add = (shot: Shot, delta: number): void => {
    if (shot.path === from) return
    const dev = develop.get(shot.path)
    if (dev?.edited && !ours.has(shot.path)) {
      ownEdits.push(shot.id)
      return
    }
    if (!from && delta === 0) return
    jobs.push({ path: shot.path, from, keepWhiteBalance, exposure: round(base + delta) })
  }
  // An unedited anchor takes the master look too, at the master's exposure.
  if (source.kind === 'master') add(anchor, 0)
  for (const f of plan.frames) add(shots.get(f.shotId)!, f.exposure)
  return { sceneId: plan.sceneId, source, jobs, ownEdits }
}
