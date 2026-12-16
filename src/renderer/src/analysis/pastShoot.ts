/**
 * Works out what was kept in a shoot culled before Sift, before anything is
 * imported, so the photographer hears at once whether the shoot can teach.
 */

export interface PastRating {
  path: string
  rating: number | null
  label: string | null
}

export interface PastCull {
  /** Kept or not, by original path. */
  kept: Map<string, boolean>
  /** Frames that carry a star, a reject flag or a colour label. */
  marked: number
  keptCount: number
}

/**
 * Lightroom stars: a frame is kept when it has at least `minStars`. Once any
 * frame of the shoot is marked, an unmarked frame was looked at and passed
 * over, so it counts as not kept. A shoot with no marks at all says nothing.
 */
export function cullFromRatings(ratings: PastRating[], minStars: number): PastCull {
  const marked = ratings.filter((r) => (r.rating !== null && r.rating !== 0) || r.label !== null).length
  const kept = new Map<string, boolean>()
  if (marked) for (const r of ratings) kept.set(r.path, (r.rating ?? 0) >= minStars)
  return { kept, marked, keptCount: [...kept.values()].filter(Boolean).length }
}

const stem = (name: string): string => name.replace(/\.\w+$/, '').toLowerCase()

/**
 * Delivered files: an original is kept when an exported file carries its name,
 * also with a suffix (IMG_0123-Edit.jpg, IMG_0123_2.jpg for IMG_0123.ARW).
 */
export function cullFromDelivered(originals: { path: string; name: string }[], deliveredNames: string[]): PastCull {
  const delivered = new Set(deliveredNames.map(stem))
  const isDelivered = (name: string): boolean => {
    const s = stem(name)
    return delivered.has(s) || [...delivered].some((d) => d.startsWith(s + '-') || d.startsWith(s + '_'))
  }
  const kept = new Map(originals.map((o) => [o.path, isDelivered(o.name)]))
  const keptCount = [...kept.values()].filter(Boolean).length
  return { kept: keptCount ? kept : new Map(), marked: keptCount, keptCount }
}
