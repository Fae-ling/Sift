import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'sift-compare-'))
for (const id of ['a', 'b', 'c', 'd']) writeFileSync(join(dir, `${id}.jpg`), 'x')
const sent: unknown[] = []

vi.mock('../src/main/store', () => ({
  cacheDir: () => dir,
  getApiKey: async () => 'key',
  getModel: async () => 'claude-opus-5-5',
  recordSpend: async () => {},
  safeId: (s: string) => s
}))
vi.mock('@anthropic-ai/sdk', () => {
  class Anthropic {
    messages = {
      parse: async (req: { messages: { content: unknown[] }[] }) => {
        sent.push(req.messages[0].content)
        return {
          stop_reason: 'end_turn',
          usage: { input_tokens: 1000, output_tokens: 100 },
          parsed_output: {
            moments: [
              { moment: 1, keep: 'B', second: '', confidence: 'high', frames: [{ frame: 'A', note: 'eyes half shut' }, { frame: 'B', note: 'eyes open, laugh at its crest' }] },
              { moment: 2, keep: 'a', second: 'B', confidence: 'low', frames: [] }
            ]
          }
        }
      }
    }
    static AuthenticationError = class extends Error {}
    static RateLimitError = class extends Error {}
    static APIConnectionError = class extends Error {}
    static APIError = class extends Error {}
  }
  return { default: Anthropic }
})

describe('compareBursts', () => {
  it('sends each burst side by side at preview size and maps the letters back to frames', async () => {
    const { compareBursts } = await import('../src/main/ai')
    const out = await compareBursts({
      projectId: 'p', genre: 'wedding', brief: { client: '' } as never, styleNotes: '',
      bursts: [{ frames: [{ shotId: 'a', flaws: '' }, { shotId: 'b', flaws: 'blink' }] }, { frames: [{ shotId: 'c', flaws: '' }, { shotId: 'd', flaws: '' }] }]
    })
    expect(out.marks.a).toMatchObject({ chosen: false, note: 'eyes half shut' })
    expect(out.marks.b).toMatchObject({ chosen: true, confidence: 'high' })
    expect(out.marks.c).toMatchObject({ chosen: true, confidence: 'low' })
    expect(out.marks.d).toMatchObject({ chosen: false, second: true })
    // Four images, all previews rather than thumbnails.
    const images = (sent[0] as { type: string }[]).filter((b) => b.type === 'image')
    expect(images).toHaveLength(4)
    expect(out.usage.costUsd).toBeGreaterThan(0)
  })
})
