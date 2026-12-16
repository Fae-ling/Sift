// What became of a decision after the cull: the stronger evidence of what the photographer keeps.
//
// A first-pass pick is a guess at a keeper. A frame that made it into the story, or that
// the photographer rated up while editing in Lightroom, is a confirmed keeper. A pick they
// later labelled Red, or a reject they later rated or labelled Green, is a correction.
import type { LaterOutcome, Shot } from '@shared/types'

/** A pick rated at least this many stars in Lightroom, above what Sift wrote, is confirmed. */
export const CONFIRM_STARS = 3

/**
 * Compares what a frame's sidecar holds now with the decision and with what Sift wrote at
 * hand-off. Returns the outcome, or null when nothing says more than the decision did.
 */
export function outcomeOf(s: Shot, now: { rating: number | null; label: string | null }, at = Date.now()): LaterOutcome | null {
  if (s.decision === null) return null
  const rating = now.rating
  const label = now.label?.trim() || null
  const written = s.sent?.rating ?? s.rating
  const make = (outcome: LaterOutcome['outcome']): LaterOutcome => ({ outcome, rating, label, at })
  if (s.decision === 'pick') {
    if (label?.toLowerCase() === 'red' || (rating !== null && rating < 0)) return make('dropped')
    if (rating !== null && rating >= CONFIRM_STARS && rating > written) return make('confirmed')
    return null
  }
  if (label?.toLowerCase() === 'green' || (rating !== null && rating >= 1)) return make('rescued')
  return null
}

/** The photographer's final word on a frame: their decision, corrected by what happened after. */
export function finalDecision(s: Shot): Shot['decision'] {
  if (s.later?.outcome === 'dropped') return 'reject'
  if (s.later?.outcome === 'rescued') return 'pick'
  return s.decision
}

/** Kept to the end: in the story sequence, or confirmed by a later rating. */
export const confirmed = (s: Shot, story: Set<string>): boolean => finalDecision(s) === 'pick' && (story.has(s.id) || s.later?.outcome === 'confirmed')
