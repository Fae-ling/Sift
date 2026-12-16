// The cull scorecard: how often each judge would have made the photographer's own calls.
//
// The taste model's self-check answers "which frame of this burst"; this answers what a
// photographer feels at the end of a cull. Of the frames I kept, how many did it say to
// keep (missed keepers)? Of the frames it said to keep, how many did I keep (wasted
// picks)? And per moment: did it keep something where I did, and nothing where I didn't?
//
// Only choices made by hand count. A suggestion or proposal accepted with one key
// agrees with itself and would flatter whoever made it. Choices made with no suggestion
// shown are counted apart for Sift: they are the only ones it cannot have influenced.
import type { Shot } from '@shared/types'
import { finalDecision } from './outcome'

/** Sift's suggestion as shown; Claude's proposals through the connection; the in-app Claude read; Claude's side-by-side choice in close calls. */
export type Judge = 'sift' | 'claude' | 'read' | 'compare'

export interface Tally {
  /** Frames the photographer kept by hand that the judge had a view on, and how many it said to keep. */
  keepers: number
  found: number
  /** Keep calls the judge made on frames decided by hand, and how many were kept. */
  calls: number
  kept: number
  /** Hand decisions the judge had a view on, and how many it called the same way. */
  decided: number
  agreed: number
}

export interface ClaudeMiss {
  frame: string
  proposed: 'pick' | 'reject'
  note?: string
}

export interface Scorecard {
  at: number
  /** Decisions made by hand, and of those, made with no suggestion shown. */
  hand: number
  unprompted: number
  frames: Partial<Record<Judge, Tally>>
  /** Per moment (burst): kept something or nothing. */
  moments: Partial<Record<Judge, Tally>>
  /** Sift's frame calls on unprompted choices only. */
  siftUnprompted?: Tally
  /** Proposals Claude marked as unsure, among frames decided by hand. */
  claudeUnsure: number
  /** Where Claude's proposal and the photographer's own choice differed, newest last. */
  claudeMisses: ClaudeMiss[]
  /**
   * How the photographer keeps moments, by hand or not: bursts with any decision, those
   * they kept something from, and those they kept two or more frames from.
   */
  keeping?: { moments: number; kept: number; twice: number }
}

/** What the photographer's past culls say about how many frames a moment earns. */
export interface Keeping {
  /** Share of moments they keep anything from. */
  rate: number
  /** Share of kept moments they keep two or more frames from. */
  twice: number
  /** Moments this rests on. */
  moments: number
}

/** Moments needed before the keep rate is trusted to thin out suggestions. */
export const MIN_KEEPING_MOMENTS = 60

/** The photographer's keep rate over the shoots given, or undefined when there are too few moments. */
export function keepingOf(cards: Scorecard[]): Keeping | undefined {
  let moments = 0
  let kept = 0
  let twice = 0
  for (const c of cards) {
    if (!c.keeping) continue
    moments += c.keeping.moments
    kept += c.keeping.kept
    twice += c.keeping.twice
  }
  return moments >= MIN_KEEPING_MOMENTS && kept ? { rate: kept / moments, twice: twice / kept, moments } : undefined
}

/** A frame the in-app read rates this high, or calls a gem, counts as its keep call. */
export const READ_KEEP = 7

const emptyTally = (): Tally => ({ keepers: 0, found: 0, calls: 0, kept: 0, decided: 0, agreed: 0 })

function count(t: Tally, keep: boolean, call: boolean): void {
  t.decided++
  if (keep === call) t.agreed++
  if (keep) {
    t.keepers++
    if (call) t.found++
  }
  if (call) {
    t.calls++
    if (keep) t.kept++
  }
}

/** Decided by the photographer's own hand, not by accepting a suggestion or a proposal. */
export const byHand = (s: Shot): boolean => s.decision !== null && s.decidedBy !== 'accepted'

/** What each judge said about a frame: keep (true), not keep (false), or no view (undefined). */
export function callOf(s: Shot, judge: Judge): boolean | undefined {
  if (judge === 'sift') {
    const shown = s.decision !== null ? s.suggestedThen : s.suggestion
    return shown ? shown === 'pick' : undefined
  }
  if (judge === 'claude') return counts(s) && !s.claude!.unsure ? s.claude!.decision === 'pick' : undefined
  if (judge === 'compare') return s.compare && !s.compare.afterDecision ? s.compare.chosen || !!s.compare.second : undefined
  return s.read ? s.read.moment >= READ_KEEP || s.read.gem : undefined
}

/** A Claude proposal made before the photographer decided: one made after it could see their call. */
const counts = (s: Shot): boolean => !!s.claude && !s.claude.afterDecision

const JUDGES: Judge[] = ['sift', 'claude', 'read', 'compare']

export function scorecardOf(shots: Shot[], at = Date.now()): Scorecard {
  const hand = shots.filter(byHand)
  const frames: Partial<Record<Judge, Tally>> = {}
  const moments: Partial<Record<Judge, Tally>> = {}
  const unprompted = emptyTally()
  const misses: ClaudeMiss[] = []
  for (const s of hand) {
    // Judged against the photographer's final word: a later correction in Lightroom counts.
    const keep = finalDecision(s) === 'pick'
    for (const j of JUDGES) {
      const call = callOf(s, j)
      if (call !== undefined) count((frames[j] ??= emptyTally()), keep, call)
    }
    if (s.blind) {
      const call = callOf(s, 'sift')
      if (call !== undefined) count(unprompted, keep, call)
    }
    const c = s.claude
    if (c && counts(s) && !c.unsure && (c.decision === 'pick') !== keep) misses.push({ frame: s.name, proposed: c.decision, note: c.note })
  }
  // A moment is judged where the photographer decided at least one of its frames by hand.
  const stacks = new Map<number, Shot[]>()
  for (const s of shots) stacks.set(s.stackId ?? -1, [...(stacks.get(s.stackId ?? -1) ?? []), s])
  const keeping = { moments: 0, kept: 0, twice: 0 }
  for (const stack of stacks.values()) {
    if (stack.some((s) => s.decision !== null)) {
      const picks = stack.filter((s) => finalDecision(s) === 'pick').length
      keeping.moments++
      if (picks) keeping.kept++
      if (picks >= 2) keeping.twice++
    }
    const decided = stack.filter(byHand)
    if (!decided.length) continue
    const keep = stack.some((s) => finalDecision(s) === 'pick')
    for (const j of JUDGES) {
      const calls = stack.map((s) => callOf(s, j)).filter((c) => c !== undefined)
      if (calls.length) count((moments[j] ??= emptyTally()), keep, calls.includes(true))
    }
  }
  return {
    at,
    hand: hand.length,
    unprompted: hand.filter((s) => s.blind).length,
    frames,
    moments,
    siftUnprompted: unprompted.decided ? unprompted : undefined,
    claudeUnsure: hand.filter((s) => counts(s) && s.claude!.unsure).length,
    claudeMisses: misses.slice(-12),
    keeping: keeping.moments ? keeping : undefined
  }
}

const add = (a: Tally | undefined, b: Tally | undefined): Tally | undefined =>
  !a ? (b ? { ...b } : undefined) : !b ? a : { keepers: a.keepers + b.keepers, found: a.found + b.found, calls: a.calls + b.calls, kept: a.kept + b.kept, decided: a.decided + b.decided, agreed: a.agreed + b.agreed }

/** Every project's scorecard added up. */
export function totalOf(cards: Scorecard[]): Scorecard {
  const total: Scorecard = { at: 0, hand: 0, unprompted: 0, frames: {}, moments: {}, claudeUnsure: 0, claudeMisses: [] }
  for (const c of [...cards].sort((a, b) => a.at - b.at)) {
    total.at = Math.max(total.at, c.at)
    total.hand += c.hand
    total.unprompted += c.unprompted
    total.claudeUnsure += c.claudeUnsure
    for (const j of JUDGES) {
      total.frames[j] = add(total.frames[j], c.frames[j])
      total.moments[j] = add(total.moments[j], c.moments[j])
      if (!total.frames[j]) delete total.frames[j]
      if (!total.moments[j]) delete total.moments[j]
    }
    total.siftUnprompted = add(total.siftUnprompted, c.siftUnprompted)
    total.claudeMisses = [...total.claudeMisses, ...c.claudeMisses].slice(-12)
    if (c.keeping) {
      const k = total.keeping ?? { moments: 0, kept: 0, twice: 0 }
      total.keeping = { moments: k.moments + c.keeping.moments, kept: k.kept + c.keeping.kept, twice: k.twice + c.keeping.twice }
    }
  }
  return total
}

/** Share as a whole percentage, or null when there is nothing to divide. */
export const share = (part: number, whole: number): number | null => (whole ? Math.round((100 * part) / whole) : null)

/** The tally in words, for Claude and for tooltips. */
export function sayTally(t: Tally): { foundYourKeepers: string; ofItsKeepsYouKept: string; sameCall: string } {
  const p = (a: number, b: number): string => (b ? `${share(a, b)}% (${a} of ${b})` : 'no data')
  return { foundYourKeepers: p(t.found, t.keepers), ofItsKeepsYouKept: p(t.kept, t.calls), sameCall: p(t.agreed, t.decided) }
}
