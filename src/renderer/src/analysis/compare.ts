// The close calls: bursts Sift's own measurements cannot settle, for Claude to compare side by side.
import type { Shot } from '@shared/types'

/** At most this many frames of a burst are shown side by side. */
export const COMPARE_FRAMES = 4
/** Bursts sent to Claude in one call. */
export const COMPARE_CHUNK = 3
/** The strongest two frames within this many points are too close for the measurements alone. */
export const CLOSE_POINTS = 10
/** Rough tokens: a preview at 1600 px is scaled by the API to about 1568 px, some 1,600 tokens; a short note out per frame. */
export const COMPARE_TOKENS = { inPerFrame: 1650, outPerFrame: 70, inPerChunk: 1200, outPerChunk: 300 }

/** Points added to the frame Claude would keep, and to a second it would also keep. */
export const COMPARE_LIFT = { chosen: 8, second: 4 }

/**
 * Bursts worth a side-by-side look: nothing decided in them yet, not yet compared, and
 * a real choice to make. That is, the two strongest clean frames are within CLOSE_POINTS,
 * or the built-in rules and the learned taste put a different frame first, or a second
 * keeper is suggested. Each comes back as its frames, strongest first, at most
 * COMPARE_FRAMES; the closest calls first.
 */
export function closeCalls(shots: Shot[]): Shot[][] {
  const stacks = new Map<number, Shot[]>()
  for (const s of shots) if (s.analysis && s.score) stacks.set(s.stackId ?? -1, [...(stacks.get(s.stackId ?? -1) ?? []), s])
  const out: { frames: Shot[]; gap: number }[] = []
  for (const stack of stacks.values()) {
    if (stack.length < 2 || stack.some((s) => s.decision !== null || s.compare)) continue
    const usable = stack.filter((s) => !s.score!.warnings.includes('misfire'))
    const ranked = [...usable].sort((a, b) => b.score!.overall - a.score!.overall)
    if (ranked.length < 2) continue
    const gap = ranked[0].score!.overall - ranked[1].score!.overall
    const byRules = [...usable].sort((a, b) => (b.score!.rules ?? b.score!.overall) - (a.score!.rules ?? a.score!.overall))[0]
    const byTaste = usable.some((s) => s.score!.learned !== undefined) ? [...usable].sort((a, b) => (b.score!.learned ?? 0) - (a.score!.learned ?? 0))[0] : byRules
    const seconds = stack.filter((s) => s.suggestion === 'pick').length > 1
    if (gap <= CLOSE_POINTS || byRules !== byTaste || seconds) out.push({ frames: ranked.slice(0, COMPARE_FRAMES), gap })
  }
  return out.sort((a, b) => a.gap - b.gap).map((x) => x.frames)
}
