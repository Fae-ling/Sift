import type { Shot } from '@shared/types'

/** Number of differing bits between two 64-bit hashes written as hex. */
export function hamming(a: string, b: string): number {
  let bits = 0
  for (let i = 0; i < a.length; i += 8) {
    let x = (parseInt(a.slice(i, i + 8), 16) ^ parseInt(b.slice(i, i + 8), 16)) >>> 0
    while (x) {
      x &= x - 1
      bits++
    }
  }
  return bits
}

/** Frames this close in time and this alike are treated as the same moment. */
export const STACK_MAX_GAP_SEC = 20
export const STACK_MAX_DISTANCE = 14

/**
 * When two frames of one camera count as the same moment. Learned from the photographer's
 * own splits and joins once there are enough of them (`fitRule`); until then the defaults.
 */
export interface BurstRule {
  /** Fingerprints at most this far apart (bits of 64) are the same moment. */
  maxDistance: number
  /** A pan or zoom inside a burst: fingerprints up to this far apart still are, if the frames came this fast. */
  panDistance: number
  panGap: number
}
export const DEFAULT_RULE: BurstRule = { maxDistance: STACK_MAX_DISTANCE, panDistance: 24, panGap: 2 }

/** How two neighbouring frames of one camera compare. */
export interface PairLook {
  /** Fingerprint distance, bits of 64. */
  distance: number
  /** Seconds between them. */
  gap: number
  /** As many sizeable faces in both. */
  sameFaces: boolean
  /** Difference in mean brightness, 0..1. */
  luma: number
}

/** Beyond this many seconds apart, alike frames must also show the same number of people to be one moment. */
const SLOW_SEC = 8

const faceCount = (s: Shot): number => s.analysis?.faces.filter((f) => f.h >= 0.05).length ?? 0

export function pairLook(a: Shot, b: Shot, gapSec: number): PairLook {
  return {
    distance: hamming(a.analysis!.hash, b.analysis!.hash),
    gap: Math.round(gapSec * 100) / 100,
    sameFaces: faceCount(a) === faceCount(b),
    luma: Math.round(Math.abs(a.analysis!.color.meanLuma - b.analysis!.color.meanLuma) * 1000) / 1000
  }
}

/** Whether two neighbouring frames are the same moment under a rule. */
export function sameMoment(p: PairLook, rule: BurstRule = DEFAULT_RULE): boolean {
  if (p.gap > STACK_MAX_GAP_SEC) return false
  // Alike frames: one moment, unless slow enough that people may have come or gone.
  if (p.distance <= rule.maxDistance) return p.gap <= SLOW_SEC || p.sameFaces
  // A quick pan or zoom inside a burst moves the fingerprint, not the light or the people.
  return p.gap <= rule.panGap && p.distance <= rule.panDistance && p.sameFaces && p.luma < 0.08
}

/** A split or join the photographer made: the two frames on either side of it, and whether they belong together. */
export interface BurstJudgement {
  /** Project and the two frame ids, so a frame pair is judged once and can be honoured on regrouping. */
  key: string
  look: PairLook
  same: boolean
}

/** Judgements needed before the rule is fitted to them. */
export const MIN_BURST_JUDGEMENTS = 6

/**
 * The rule that agrees best with the photographer's splits and joins. Of the rules that
 * agree equally well, the one closest to the defaults, so a handful of corrections moves
 * the thresholds no further than they ask.
 */
export function fitRule(judgements: BurstJudgement[]): BurstRule {
  if (judgements.length < MIN_BURST_JUDGEMENTS) return DEFAULT_RULE
  let best = DEFAULT_RULE
  let bestScore = -1
  let bestOff = Infinity
  for (let maxDistance = 6; maxDistance <= 22; maxDistance += 2) {
    for (let panDistance = maxDistance; panDistance <= 32; panDistance += 2) {
      for (const panGap of [0, 1, 2, 3, 5]) {
        const rule = { maxDistance, panDistance, panGap }
        const score = judgements.filter((j) => sameMoment(j.look, rule) === j.same).length
        const off = Math.abs(maxDistance - DEFAULT_RULE.maxDistance) + Math.abs(panDistance - DEFAULT_RULE.panDistance) / 2 + Math.abs(panGap - DEFAULT_RULE.panGap)
        if (score > bestScore || (score === bestScore && off < bestOff)) {
          best = rule
          bestScore = score
          bestOff = off
        }
      }
    }
  }
  return best
}

/** The key under which a pair of frames is judged. */
export const pairKey = (projectId: string, a: string, b: string): string => `${projectId}:${a}|${b}`

/** The camera body a shot came from, for clock correction and stacking. */
export const bodyOf = (shot: Shot): string => shot.body ?? shot.camera ?? 'Unknown camera'

/**
 * Splits a shoot into scenes (a pause in shooting starts a new one) and, inside
 * each scene, into stacks of near-identical frames: bursts and repeated takes.
 * Returns the shots in capture order with sceneId and stackId filled in.
 *
 * `clockOffsets` (seconds per camera body) corrects cameras whose clocks
 * disagree, so two bodies at one wedding interleave in true order. A stack
 * never mixes bodies: two cameras see a moment from different places.
 */
export function groupShots(
  shots: Shot[],
  sceneGapSec: number,
  clockOffsets: Record<string, number> = {},
  options: { rule?: BurstRule; projectId?: string; judged?: Map<string, boolean> } = {}
): Shot[] {
  const rule = options.rule ?? DEFAULT_RULE
  const at = (s: Shot): number => s.time + (clockOffsets[bodyOf(s)] ?? 0) * 1000
  const sorted = [...shots].sort((a, b) => at(a) - at(b) || a.name.localeCompare(b.name, undefined, { numeric: true }))
  let scene = 0
  let stack = 0
  let prev: Shot | undefined
  /** The stack currently open for each body, and its last frame. */
  const open = new Map<string, { stack: number; last: Shot }>()
  return sorted.map((shot) => {
    const gap = prev ? (at(shot) - at(prev)) / 1000 : 0
    if (!prev || gap > sceneGapSec) {
      scene++
      open.clear()
    }
    const body = bodyOf(shot)
    const mine = open.get(body)
    // A pair the photographer split or joined by hand stays as they left it.
    const said = mine && options.projectId ? options.judged?.get(pairKey(options.projectId, mine.last.id, shot.id)) : undefined
    const alike =
      !!mine &&
      !!shot.analysis &&
      !!mine.last.analysis &&
      (said ?? sameMoment(pairLook(mine.last, shot, (at(shot) - at(mine.last)) / 1000), rule))
    const id = alike ? mine!.stack : ++stack
    open.set(body, { stack: id, last: shot })
    prev = shot
    return { ...shot, sceneId: scene, stackId: id }
  })
}
