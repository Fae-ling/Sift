import { describe, expect, it } from 'vitest'
import { cullFromDelivered, cullFromRatings } from '../src/renderer/src/analysis/pastShoot'

describe('cullFromRatings', () => {
  const r = (path: string, rating: number | null, label: string | null = null) => ({ path, rating, label })

  it('counts unrated frames as not kept once the shoot has stars', () => {
    const cull = cullFromRatings([r('a', 5), r('b', null), r('c', 0), r('d', 2)], 3)
    expect(cull.marked).toBe(2)
    expect(cull.keptCount).toBe(1)
    expect([...cull.kept]).toEqual([
      ['a', true],
      ['b', false],
      ['c', false],
      ['d', false]
    ])
  })

  it('says nothing about a shoot with no stars or labels', () => {
    const cull = cullFromRatings([r('a', null), r('b', 0)], 1)
    expect(cull.marked).toBe(0)
    expect(cull.kept.size).toBe(0)
  })

  it('treats a Lightroom reject and a colour label as marks', () => {
    const cull = cullFromRatings([r('a', -1), r('b', null, 'Red'), r('c', null)], 1)
    expect(cull.marked).toBe(2)
    expect(cull.keptCount).toBe(0)
  })
})

describe('cullFromDelivered', () => {
  it('matches exports with a suffix to their original', () => {
    const originals = [
      { path: '/o/IMG_0123.ARW', name: 'IMG_0123.ARW' },
      { path: '/o/IMG_0124.ARW', name: 'IMG_0124.ARW' },
      { path: '/o/IMG_0125.ARW', name: 'IMG_0125.ARW' }
    ]
    const cull = cullFromDelivered(originals, ['img_0123-Edit.jpg', 'IMG_0125_2.jpg'])
    expect(cull.keptCount).toBe(2)
    expect(cull.kept.get('/o/IMG_0124.ARW')).toBe(false)
  })

  it('says nothing when no delivered file matches', () => {
    const cull = cullFromDelivered([{ path: '/o/A.ARW', name: 'A.ARW' }], ['final-01.jpg'])
    expect(cull.keptCount).toBe(0)
    expect(cull.kept.size).toBe(0)
  })
})
