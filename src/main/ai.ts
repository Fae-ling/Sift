import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import {
  MODELS,
  styleCacheId,
  type AtmosphereAdvice,
  type AtmosphereRequest,
  type TuneRequest,
  type TuneResult,
  type DevelopStyleRequest,
  type NameFacesRequest,
  type NameFacesResult,
  type StyleProposal,
  type EssenceRequest,
  type StyleEssence,
  type Brief,
  type Genre,
  type NarrativeRead,
  type ReadRequest,
  type ReadResult,
  type CompareRequest,
  type CompareResult,
  type CompareMark,
  type StoryAdvice,
  type StoryRequest,
  type Usage
} from '@shared/types'
import { cacheDir, getApiKey, getModel, recordSpend, safeId } from './store'

/**
 * The paid layer. Everything measurable (focus, blinks, duplicates, exposure)
 * is done on the user's machine for free; Claude is only asked the questions
 * that need taste and the brief: which frames tell the story, and how to grade.
 */

const MENTOR = `You are a mentor to a working photographer who also shoots cinematic video and does graphic design. They do their own culling and editing in Lightroom Classic, Photoshop and DaVinci Resolve. Your job is to make them a better artist, not to do the work for them.

How to advise:
- Ground every suggestion in what is visible in the frames and in the brief. Name the principle behind it (colour contrast, tonal hierarchy, pacing, visual rhythm, eye-line, and so on) so the reasoning transfers to the next shoot.
- Give direction and rough magnitude ("pull highlights down a little, about a third of a stop"), never a preset or exact slider recipe to copy. They decide the final values by eye.
- Where the client's ask and the photographer's intention pull in different directions, say so plainly and suggest how to serve both.
- Be honest. If a frame is weak or the set has a hole, say it kindly and specifically.
- Write plainly and briefly. No flattery, no filler.`

/** What the app has learned about this photographer, as a block of the prompt. Empty when nothing is known yet. */
const learnedText = (context: string | undefined): string =>
  context?.trim()
    ? `\n\nWhat the culling software has learned about this photographer from their own decisions. Use it to judge what THEY would keep, not what photographers in general would; where your own judgement differs from their habit, say so rather than hide it:\n${context.trim()}`
    : ''

const briefText = (genre: Genre, b: Brief): string =>
  [
    `Genre: ${genre}`,
    ...(b.summary?.trim() ? [`The shoot in a line: ${b.summary.trim()}`] : []),
    ...(b.want?.length ? [`Wanted in this shoot (count as good, even when they look like negative emotions such as pain or sadness): ${b.want.join(', ')}`] : []),
    ...(b.avoid?.length ? [`Avoided in this shoot (count against a frame): ${b.avoid.join(', ')}`] : []),
    `Client: ${b.client || 'not given'}`,
    `Client asked for: ${b.clientAsk || 'not given'}`,
    `Photographer's intention: ${b.intention || 'not given'}`,
    `Mood words: ${b.moodWords || 'not given'}`,
    `Colour / visual references: ${b.references || 'not given'}`,
    `Deliverables: ${b.deliverables || 'not given'}`,
    `Target number of final images: ${b.targetCount || 'undecided'}`
  ].join('\n')

async function client(): Promise<Anthropic> {
  const apiKey = await getApiKey()
  if (!apiKey) throw new Error('Add your Anthropic API key in Settings to use AI advice.')
  return new Anthropic({ apiKey })
}

async function image(projectId: string, file: string): Promise<Anthropic.ImageBlockParam> {
  const data = await fs.readFile(join(cacheDir(projectId), file))
  return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: data.toString('base64') } }
}

function usage(model: string, u: Anthropic.Usage): Usage {
  const price = MODELS.find((m) => m.id === model) ?? MODELS[0]
  const written = u.cache_creation_input_tokens ?? 0
  const cached = u.cache_read_input_tokens ?? 0
  const input = u.input_tokens + written + cached
  // Writing to the cache costs 1.25x the input price, reading from it 0.1x.
  const billed = u.input_tokens + written * 1.25 + cached * 0.1
  return {
    model,
    inputTokens: input,
    cachedTokens: cached,
    outputTokens: u.output_tokens,
    costUsd: (billed * price.inPerM + u.output_tokens * price.outPerM) / 1_000_000
  }
}

async function ask<T>(
  schema: z.ZodType<T>,
  content: Anthropic.ContentBlockParam[],
  effort: 'medium' | 'high' = 'medium'
): Promise<{ value: T; usage: Usage }> {
  const model = await getModel()
  const anthropic = await client()
  let response
  try {
    response = await anthropic.messages.parse({
      model,
      max_tokens: 16000,
      system: MENTOR,
      output_config: { effort, format: zodOutputFormat(schema) },
      messages: [{ role: 'user', content }]
    })
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error('The API key was rejected. Check it in Settings.')
    if (err instanceof Anthropic.RateLimitError) throw new Error('Rate limited by the API. Wait a minute and try again.')
    if (err instanceof Anthropic.APIConnectionError) throw new Error('Could not reach the API. Check your connection.')
    if (err instanceof Anthropic.APIError) throw new Error(`The API returned an error: ${err.message}`)
    throw err
  }
  if (response.stop_reason === 'refusal') throw new Error('The model declined to comment on these images.')
  if (response.stop_reason === 'max_tokens' || !response.parsed_output) {
    throw new Error('The advice came back incomplete. Try again with fewer frames.')
  }
  const cost = usage(model, response.usage)
  await recordSpend(cost.costUsd).catch(() => {})
  return { value: response.parsed_output, usage: cost }
}

const StorySchema = z.object({
  summary: z.string().describe('Two or three sentences: what story these frames can tell and how well they serve the brief.'),
  sequence: z
    .array(
      z.object({
        frame: z.number().describe('Frame number as labelled.'),
        role: z.string().describe('Its job in the sequence, e.g. "opener: sets the place", "emotional peak", "breather", "closer".'),
        why: z.string().describe('One sentence on why this frame, here.')
      })
    )
    .describe('The recommended delivery sequence, in viewing order.'),
  cut: z
    .array(z.object({ frame: z.number(), why: z.string() }))
    .describe('Frames to leave out, and the specific reason for each (repeats another frame, weak expression, breaks the mood...).'),
  gaps: z.array(z.string()).describe('What the story is missing that could still be found among unpicked frames or shot next time.'),
  lesson: z.string().describe('One transferable sequencing principle this set illustrates, in two or three sentences.')
})

/** Sends small thumbnails of the candidate frames and asks for a sequence. */
export async function storyAdvice(req: StoryRequest): Promise<StoryAdvice> {
  const content: Anthropic.ContentBlockParam[] = [
    {
      type: 'text',
      text: `${briefText(req.genre, req.brief)}${learnedText(req.context)}\n\nBelow are ${req.frames.length} candidate frames in capture order. Each is labelled with a frame number, its scene, capture time and shot type. "picked" means the photographer has already chosen it.`
    }
  ]
  for (const [i, f] of req.frames.entries()) {
    content.push({
      type: 'text',
      text: `Frame ${i + 1} | scene ${f.scene} | ${f.time} | ${f.shotType}${f.faces ? `, ${f.faces} face(s)` : ''}${f.picked ? ' | picked' : ''}`
    })
    content.push(await image(req.projectId, `${safeId(f.shotId)}_t.jpg`))
  }
  content.push({
    type: 'text',
    text: `Build the strongest delivery sequence${req.brief.targetCount ? ` of about ${req.brief.targetCount} frames` : ''} from these candidates. Think like a picture editor: an opener that sets the scene, variety of scale (wide, medium, close, detail), a rhythm of energy and rest, and a closer that lands. Refer to frames by number.`
  })

  const { value, usage } = await ask(StorySchema, content)
  const id = (n: number): string | undefined => req.frames[n - 1]?.shotId
  return {
    summary: value.summary,
    sequence: value.sequence.flatMap((s) => (id(s.frame) ? [{ shotId: id(s.frame)!, role: s.role, why: s.why }] : [])),
    cut: value.cut.flatMap((c) => (id(c.frame) ? [{ shotId: id(c.frame)!, why: c.why }] : [])),
    gaps: value.gaps,
    lesson: value.lesson,
    usage
  }
}

const ReadSchema = z.object({
  frames: z.array(
    z.object({
      frame: z.number().describe('Frame number as labelled.'),
      beat: z.string().describe('The chapter of the story plan this frame belongs to, by its exact name, or "Other".'),
      emotion: z.string().describe('The dominant emotion of the main person in one or two lowercase words. Use a name from the known list where it fits, a new precise one where none does ("grief", "battle fury", "mischief"), and "calm" when the face is at rest.'),
      moment: z.number().describe('0 to 10: how much this frame carries emotionally and for the story. 5 is a competent, unremarkable frame.'),
      gem: z.boolean().describe('True only if the frame has a listed technical flaw and is still worth keeping for what it holds.'),
      what: z.string().describe('One plain sentence saying what is happening in the frame, as you would describe it to someone who cannot see it: who, doing what, where. No judgement.'),
      tags: z.array(z.string()).describe('Two to five lowercase words or short phrases naming what is happening ("first dance", "toast", "getting ready", "sword clash", "blowing out candles", "walking away"). Reuse words from the known list where they fit; the software learns to recognise these by itself from your examples, so be consistent.'),
      gesture: z.string().describe('The body gesture that carries the frame, in one to three lowercase words, from the known gestures where one fits ("embrace", "arms raised", "hand to face"), or "none".'),
      note: z.string().describe('One short sentence: why the frame matters or does not, for this brief and this photographer.')
    })
  )
})

/**
 * The editor's read: looks at one or two thumbnails per moment and says what
 * each frame carries, beyond whether it is sharp. Called once per chunk of frames.
 */
export async function narrativeRead(req: ReadRequest): Promise<ReadResult> {
  const plan = req.beats.map((b) => `- ${b.name}: ${b.look}`).join('\n')
  // Everything up to the cache marker is identical for every chunk of a shoot, so the API can reuse it.
  // Anything that differs per chunk (like how many frames follow) must come after it.
  const content: Anthropic.ContentBlockParam[] = [
    {
      type: 'text',
      text: `${briefText(req.genre, req.brief)}\n\nStory plan for this shoot:\n${plan}\n\nEmotions the app already knows by name: ${req.emotions.join(', ')}.${req.gestures?.length ? `\nGestures it knows: ${req.gestures.join(', ')}.` : ''}${req.happenings?.length ? `\nWords already used for what is happening: ${req.happenings.join(', ')}.` : ''}${learnedText(req.context)}${req.styleNotes ? `\n\nThe photographer is culling for a particular feeling. Let it shape what you value, without overriding the brief:\n${req.styleNotes}` : ''}`,
      cache_control: { type: 'ephemeral' }
    },
    {
      type: 'text',
      text: `Below are ${req.frames.length} frames in capture order, each labelled with a number, scene, time, shot type and any technical flaws already measured.`
    }
  ]
  for (const [i, f] of req.frames.entries()) {
    content.push({ type: 'text', text: `Frame ${i + 1} | scene ${f.scene} | ${f.time} | ${f.shotType}${f.flaws ? ` | flaws: ${f.flaws}` : ''}${f.people ? ` | people: ${f.people}` : ''}${f.decided ? ` | already ${f.decided} by the photographer` : ''}` })
    content.push(await image(req.projectId, `${safeId(f.shotId)}_t.jpg`))
  }
  content.push({
    type: 'text',
    text: `Read every frame the way an experienced picture editor would on a first pass through a contact sheet. Technical quality has already been measured, so do not grade sharpness or exposure. Look for what cannot be measured: gesture, expression, connection between people, anticipation, the in-between moment, an unrepeatable instant, a frame that says something about who these people are. A blurred or badly exposed frame of a real moment can be worth more than a clean frame of nothing; mark those as gems. Be discriminating: most frames in any shoot are a 4 to 6, and a set where everything scores 8 is useless to the photographer. Return one entry per frame.`
  })

  const { value, usage } = await ask(ReadSchema, content)
  const reads: Record<string, NarrativeRead> = {}
  for (const f of value.frames) {
    const shot = req.frames[f.frame - 1]
    if (!shot) continue
    reads[shot.shotId] = { beat: f.beat, emotion: f.emotion, moment: Math.min(10, Math.max(0, f.moment)), gem: f.gem && !!shot.flaws, note: f.note, what: f.what, tags: f.tags.map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 5), gesture: f.gesture.trim().toLowerCase() }
  }
  return { reads, usage }
}

const CompareSchema = z.object({
  moments: z.array(
    z.object({
      moment: z.number().describe('The moment number as labelled.'),
      keep: z.string().describe('The letter of the one frame to keep from this moment.'),
      second: z.string().describe('The letter of a second frame that is a different picture and also worth keeping, or an empty string. Leave it empty for near copies.'),
      confidence: z.enum(['low', 'medium', 'high']).describe('How clear the choice is.'),
      frames: z
        .array(z.object({ frame: z.string().describe('The letter.'), note: z.string().describe('One sentence: what this frame has or lacks against the others (eyes, expression, gesture, timing, focus on the eyes).') }))
        .describe('One entry per frame of the moment.')
    })
  )
})

/**
 * The close calls: bursts where Sift's own measurements cannot separate the best frames,
 * shown side by side at preview size (1600 px), so eyes, expression and timing can be
 * judged the way the photographer would at 100%. A direct comparison is asked for, not a
 * score per frame.
 */
export async function compareBursts(req: CompareRequest): Promise<CompareResult> {
  const content: Anthropic.ContentBlockParam[] = [
    {
      type: 'text',
      text: `${briefText(req.genre, req.brief)}${learnedText(req.context)}${req.styleNotes ? `\n\nThe feeling being culled for:\n${req.styleNotes}` : ''}`,
      cache_control: { type: 'ephemeral' }
    },
    {
      type: 'text',
      text: `Below are ${req.bursts.length} moments. Each is a burst of near-identical frames, labelled with letters, that the culling software could not separate on its measurements. The images are large enough to judge eyes and expression.`
    }
  ]
  const letter = (i: number): string => String.fromCharCode(65 + i)
  for (const [m, burst] of req.bursts.entries()) {
    content.push({ type: 'text', text: `Moment ${m + 1}` })
    for (const [i, f] of burst.frames.entries()) {
      content.push({ type: 'text', text: `Frame ${letter(i)}${f.flaws ? ` | measured: ${f.flaws}` : ''}${f.people ? ` | people: ${f.people}` : ''}` })
      content.push(await image(req.projectId, `${safeId(f.shotId)}.jpg`))
    }
  }
  content.push({
    type: 'text',
    text: `For each moment, choose the one frame this photographer would keep, as a picture editor comparing them side by side at full size: open, sharp eyes where they matter, the crest of the expression or gesture, nothing awkward caught mid-movement, and the frame that best serves the brief. Name a second frame only when it is a genuinely different picture worth delivering as well. Be honest about confidence: when the frames are interchangeable, say low.`
  })
  const { value, usage } = await ask(CompareSchema, content)
  const marks: Record<string, Omit<CompareMark, 'at'>> = {}
  for (const m of value.moments) {
    const burst = req.bursts[m.moment - 1]
    if (!burst) continue
    const at = (l: string): number => l.trim().toUpperCase().charCodeAt(0) - 65
    const keep = at(m.keep)
    const second = m.second.trim() ? at(m.second) : -1
    burst.frames.forEach((f, i) => {
      const note = m.frames.find((x) => at(x.frame) === i)?.note
      marks[f.shotId] = { chosen: i === keep, second: i === second && i !== keep ? true : undefined, note, confidence: m.confidence }
    })
  }
  return { marks, usage }
}

const EssenceSchema = z.object({
  summary: z.string().describe('Three or four sentences: what these photographs have in common and what the photographer seems to care about.'),
  principles: z.array(z.string()).describe('Four to seven selection principles, each one sentence, phrased so they could guide a cull: what kind of frame this photographer keeps.'),
  lookFor: z.array(z.string()).describe('Concrete things to look for in a contact sheet when choosing in this spirit: gestures, distances, light, timing.'),
  forgive: z.array(z.string()).describe('Technical imperfections this photographer evidently accepts when the picture is right, as seen in the samples.')
})

/**
 * Looks at a sample of a reference gallery and puts into words how its
 * photographer appears to choose. A gallery shows only what was kept, so this
 * is an inference about taste, not a record of anyone's actual cull.
 */
export async function styleEssence(req: EssenceRequest): Promise<StyleEssence> {
  const content: Anthropic.ContentBlockParam[] = [
    {
      type: 'text',
      text: `These are ${req.samples.length} photographs from a gallery the photographer admires and wants to learn from: "${req.name}". They are final, published selections. Measured facts about the whole gallery:\n${req.facts}`
    }
  ]
  for (const sample of req.samples) content.push(await image(styleCacheId(safeId(req.styleId)), `${safeId(sample)}_t.jpg`))
  content.push({
    type: 'text',
    text: 'Work out what makes these the chosen frames. Do not describe the photographs one by one and do not dwell on colour grading or gear. Infer the taste behind the selection: what moments, gestures, relationships, distances and kinds of light keep recurring, what is conspicuously absent, and which imperfections were clearly judged not to matter. Write it so it can be used as guidance when culling a different shoot.'
  })
  const { value, usage } = await ask(EssenceSchema, content)
  return { ...value, usage }
}

const jpeg = (data: string): Anthropic.ImageBlockParam => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })

const NamesSchema = z.object({
  faces: z.array(
    z.object({
      face: z.number().describe('Face number as labelled.'),
      emotion: z.string().describe('The emotion in one or two lowercase words. Reuse a known name where it fits; coin a precise new one where none does; "unclear" if the face cannot be read.'),
      description: z.string().describe('For a new emotion: one sentence on what it looks like on a face. Empty for a known one.'),
      valence: z.number().describe('-1 (painful) to 1 (pleasant).'),
      arousal: z.number().describe('0 (still) to 1 (intense).')
    })
  )
})

/** Names the emotion on each of a set of face crops, to teach the app's own emotion reading. */
export async function nameFaces(req: NameFacesRequest): Promise<NameFacesResult> {
  const content: Anthropic.ContentBlockParam[] = [
    {
      type: 'text',
      text: `These are ${req.faces.length} faces cropped from a photographer's work (${req.context || 'various shoots'}). Their software reads facial expressions but could not name these. Emotions it already knows:\n${req.vocabulary.map((v) => `- ${v.name}: ${v.description}`).join('\n')}`
    }
  ]
  req.faces.forEach((f, i) => {
    content.push({ type: 'text', text: `Face ${i + 1}` })
    content.push(jpeg(f.jpeg))
  })
  content.push({
    type: 'text',
    text: 'Name the emotion each face shows. Judge only what the face shows; do not guess who the person is. Prefer a known name when it fits well. Where it does not, give the precise word a photographer would use, and describe it, so the software can learn it as a new emotion. Small crops can be ambiguous: say "unclear" rather than guess.'
  })
  const { value, usage } = await ask(NamesSchema, content)
  return {
    names: value.faces.flatMap((f) => {
      const face = req.faces[f.face - 1]
      const emotion = f.emotion.trim().toLowerCase()
      return face && emotion && emotion !== 'unclear' ? [{ id: face.id, emotion, description: f.description, valence: f.valence, arousal: f.arousal }] : []
    }),
    usage
  }
}

const StyleSchema = z.object({
  feeling: z.string().describe('Two sentences: what pictures in this style are for and what they should feel like.'),
  tags: z.array(z.string()).describe('Three to six tags for what this style is after: atmosphere words and emotions, including ones that look negative but are wanted here.'),
  chapters: z
    .array(z.object({ name: z.string(), look: z.string().describe('What makes a frame from this chapter worth keeping.'), must: z.boolean().describe('True if a shoot in this style must not come back without it.') }))
    .describe('Five to nine chapters a shoot in this style contains, in the order they usually happen.'),
  emotions: z
    .array(z.object({ name: z.string().describe('Lowercase; from the known list where possible.'), weight: z.number().describe('-1 (works against the picture) to 1 (what the picture is for).'), why: z.string() }))
    .describe('How much this style values each emotion that matters to it. Include the ones it works against.'),
  lookFor: z.array(z.string()).describe('Four to eight concrete markers of a keeper in this style.'),
  forgive: z.array(z.string()).describe('Technical imperfections this style accepts when the picture is right.'),
  balance: z.number().describe('0 to 1: how much the moment counts against technical craft when choosing (0.35 for product-like work, 0.6 for documentary).'),
  notes: z.string().describe('Three or four sentences for the photographer: what you set or changed, and on what evidence.')
})

/**
 * Develops a shoot style from its name and description, or refines an existing
 * one from what the photographer's own decisions in it have shown.
 */
export async function developStyle(req: DevelopStyleRequest): Promise<StyleProposal> {
  const content: Anthropic.ContentBlockParam[] = [
    {
      type: 'text',
      text: `A photographer is defining a style of shoot for their culling software, so that it knows what to look for. Style: "${req.name}" (closest general kind: ${req.family}).\n\nThe style as it stands:\n${req.current}\n\nEmotions the software can already recognise on faces: ${req.vocabulary.join(', ')}.${req.evidence ? `\n\nWhat the photographer's own culling in this style has shown:\n${req.evidence}` : ''}`
    }
  ]
  for (const id of req.samples?.shotIds ?? []) content.push(await image(safeId(req.samples!.cacheId), `${safeId(id)}_t.jpg`))
  content.push({
    type: 'text',
    text: `${req.samples?.shotIds.length ? 'The images above are frames the photographer kept in this style. ' : ''}${req.evidence ? 'Refine the style: keep what the evidence supports, change what it contradicts, and say which is which.' : 'Develop the style from what such shoots are and what their clients and audiences value.'} Be specific to this kind of work rather than generic: name the moments that cannot be repeated, the emotions that carry it, and the flaws nobody minds. You may name emotions the software does not know yet if the style needs them.`
  })
  const { value, usage } = await ask(StyleSchema, content)
  return {
    ...value,
    balance: Math.min(0.85, Math.max(0.15, value.balance)),
    emotions: value.emotions.map((e) => ({ ...e, name: e.name.trim().toLowerCase(), weight: Math.min(1, Math.max(-1, e.weight)) })),
    usage
  }
}

const AtmosphereSchema = z.object({
  reading: z.string().describe('Two or three sentences: what atmosphere the look has now, and how far it is from the concept.'),
  moves: z.array(z.object({ what: z.string(), why: z.string() })).describe('Three to six changes to the look, each with the reason it serves the concept.'),
  look: z.object({
    blackLift: z.number().describe('0 (true black) to 0.15 (faded, matte shadows).'),
    whiteHold: z.number().describe('0.85 (highlights held back, soft) to 1 (full white).'),
    contrast: z.number().describe('-0.4 (flat, gentle) to 0.4 (steep, punchy).'),
    shadowHue: z.number().describe('0 to 360, as on a colour wheel: 0 red, 60 yellow, 120 green, 180 cyan, 240 blue, 300 magenta.'),
    shadowStrength: z.number().describe('0 (no tint) to 40 (strong).'),
    midHue: z.number(),
    midStrength: z.number(),
    highlightHue: z.number(),
    highlightStrength: z.number(),
    saturation: z.number().describe('0.5 (muted) to 1.5 (vivid); 1 leaves colour as it is.')
  })
})

/** Suggests how a look should be shaped so that its atmosphere carries the concept of the shoot. */
export async function atmosphere(req: AtmosphereRequest): Promise<AtmosphereAdvice> {
  const { value, usage } = await ask(AtmosphereSchema, [
    jpeg(req.jpeg),
    {
      type: 'text',
      text: `The concept of this shoot: ${req.concept}\n\nA colour look has been measured for it:\n${req.measured}\n\nSuggest how to shape the look so that its atmosphere serves the concept: tone (how deep the blacks, how soft the highlights, how much contrast), the tint of shadows, midtones and highlights, and how much colour. Keep skin believable unless the concept plainly calls for otherwise, and prefer restraint: tint strengths above 20 are rarely right. Give the look as numbers as well as words, so it can be turned into a preset.`
    }
  ])
  const k = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
  const l = value.look
  return {
    reading: value.reading,
    moves: value.moves,
    look: {
      blackLift: k(l.blackLift, 0, 0.15), whiteHold: k(l.whiteHold, 0.85, 1), contrast: k(l.contrast, -0.4, 0.4),
      shadowHue: ((l.shadowHue % 360) + 360) % 360, shadowStrength: k(l.shadowStrength, 0, 40),
      midHue: ((l.midHue % 360) + 360) % 360, midStrength: k(l.midStrength, 0, 40),
      highlightHue: ((l.highlightHue % 360) + 360) % 360, highlightStrength: k(l.highlightStrength, 0, 40),
      saturation: k(l.saturation, 0.5, 1.5)
    },
    usage
  }
}

const confidence = z.enum(['low', 'medium', 'high']).describe('How sure the evidence lets you be. "high" only for patterns with plenty of decisions behind them.')
const TuneSchema = z.object({
  reading: z.string().describe('Four to six plain sentences for the photographer: what their decisions show they value and forgive, where the evidence is thin or contradictory, and what you propose and why.'),
  priors: z
    .array(z.object({ feature: z.string().describe('A measurement key exactly as listed.'), weight: z.number().describe('Proposed weight in log-odds per unit of the measurement (measurements run 0 to 1); typical values -3 to 3; 0 means it should not matter.'), confidence, why: z.string() }))
    .describe('Measurements the taste model should lean on, or stop leaning on, and how much. Only where the evidence or the photographer\'s stated aims support it; leave out the rest.'),
  forgive: z
    .array(z.object({ flaw: z.string().describe('A flaw exactly as listed.'), asset: z.string().nullable().describe('An asset exactly as listed, or null for the flaw by itself.'), factor: z.number().describe('0 = the mistake counts fully; 1 = with this asset such frames are kept as often as clean ones.'), confidence, why: z.string() }))
    .describe('Rules for which mistakes this photographer forgives, and when.'),
  exclude: z.array(z.object({ key: z.string().describe('A ledger key as listed, or feature:<key> to stop the taste model using a measurement.'), why: z.string() })).describe('Patterns that look like coincidence or a measuring artefact rather than taste, and should not be used.'),
  styles: z
    .array(z.object({ styleId: z.string(), emotions: z.array(z.object({ name: z.string(), weight: z.number().describe('-1 works against the picture, 1 is what it is for.'), why: z.string() })), balance: z.number().nullable().describe('0..1, how much the moment counts against craft; null to leave it.'), why: z.string() }))
    .describe('Changes to shoot styles where the decisions made in them disagree with how the style is set.'),
  questions: z.array(z.string()).describe('Up to four questions only the photographer can settle, where the data cannot.')
})

/**
 * Claude reviews what the culling software has collected about one
 * photographer, reasons about it, and proposes settings. Text only: no
 * photographs are sent. The photographer approves each proposal before it is used.
 */
export async function tuneLearning(req: TuneRequest): Promise<TuneResult> {
  const list = (items: string[]): string => (items.length ? items.join(', ') : 'none yet')
  const { value, usage } = await ask(
    TuneSchema,
    [
      {
        type: 'text',
        text: `You are reviewing what a culling app has learned about one photographer, so that it learns their taste faster and more soundly than it can from counting alone. Below is everything it has collected, as numbers and words.

How the app works:
- Each frame gets a craft score (focus, eyes, exposure, composition) and a moment score (emotion on faces weighed by the shoot style, closeness, gesture, rarity, key people), blended by a balance.
- A small logistic model ("the taste model") learns from the photographer's decisions over the listed measurements. Your proposed weights become its starting point and are pulled on with a strength of 10, 25 or 50 decisions' worth (low, medium, high confidence); real decisions outweigh them as they accumulate. Guidance that makes the model worse on held-back decisions is set aside automatically.
- A ledger files each decided frame by its flaws and assets; forgiveness rules say which flaws this photographer forgives, and with which asset. Your rules count as 4, 8 or 16 frames of evidence.
- Shoot styles weigh emotions from -1 to 1.

Your job: reason like an experienced picture editor and a careful statistician at once. Separate real taste from coincidence and small numbers. Explain the photographer's pattern back to them. Propose only what the evidence supports, prefer few strong proposals to many weak ones, and mark confidence honestly. Where evidence is thin, you may still propose what this kind of work generally calls for, at low confidence, and say so.

Measurement keys: ${req.allowed.features.map((f) => `${f.key} (${f.meaning})`).join('; ')}
Flaws: ${list(req.allowed.flaws)}
Assets: ${list(req.allowed.assets)}
Ledger keys: ${list(req.allowed.ledgerKeys)}
Styles: ${req.allowed.styles.map((s) => `${s.id} = ${s.name}`).join('; ')}

THE DATA
${req.digest}`
      }
    ],
    'high'
  )
  return { ...value, usage }
}
