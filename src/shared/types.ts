// Types shared by the main process, the preload bridge and the renderer.

export type Genre = 'portrait' | 'wedding' | 'event' | 'fashion' | 'other'

export interface Brief {
  /** The shoot in one line, e.g. "Novák wedding, 40 finals, warm and candid". Often the only thing filled in. */
  summary?: string
  /** Feelings and things this shoot is after, as tags. Unset: the style's. A wanted tag counts as good even when it looks like a negative emotion (pain, sadness). */
  want?: string[]
  /** What counts against a frame in this shoot, as tags. Unset: the style's. */
  avoid?: string[]
  client: string
  /** What the client asked for, in their words. */
  clientAsk: string
  /** What you want the work to say. */
  intention: string
  /** Three to six mood words, e.g. "warm, quiet, nostalgic". */
  moodWords: string
  /** Colour direction, references, films, photographers. */
  references: string
  deliverables: string
  /** How many final images to deliver. 0 = undecided. */
  targetCount: number
  deadline: string
}

export interface FaceInfo {
  /** Bounding box in 0..1 image coordinates. */
  x: number
  y: number
  w: number
  h: number
  /** 0 = wide open, 1 = fully closed (worst of the two eyes). */
  blink: number
  smile: number
  /** Relative sharpness of the eye region, comparable between frames. */
  sharpness: number
  /**
   * Sharpness of the eyes measured on the largest picture the file holds, with the eye band
   * scaled to a standard width, so close-ups, wide shots and camera bodies compare fairly.
   * Absent for frames imported before it was measured.
   */
  eyeSharpness?: number
  /** Width of the eye band in the file's own pixels: below the standard width the eye was too small to scale. */
  eyePixels?: number
  /** The eye band, in 0..1 image coordinates (x0, y0, x1, y1). */
  eyes?: number[]
  /** How open the eyes are: lid gap over eye width, mean of both. About 0.25 to 0.35 open, under 0.1 shut. */
  aperture?: number
  /** How open the mouth is, 0..1. With a smile, this is a laugh. */
  jawOpen?: number
  /** Cheeks raised and eyes narrowed, 0..1: what separates a felt smile from a posed one. */
  squint?: number
  /** Head turn, about -1 (facing image-left) to 1 (facing image-right). */
  yaw?: number
  /** The face model's 51 expression measurements, 0..100 each, in the order of SHAPES in emotion.ts. */
  shapes?: number[]
  /** What tells this face from others in the shoot: 48 numbers (-100..100) from a small picture of it. */
  id?: number[]
  /** Hair and clothes colour (r, g, b each, 0..255): people rarely change either during a shoot. */
  wear?: number[]
  /** Mean skin hue (degrees) and saturation (0..1) sampled on the cheeks. */
  skinHue: number | null
  skinSat: number | null
}

export interface ColorStats {
  /** Mean luminance 0..1 (display-referred). */
  meanLuma: number
  /** 5th and 95th luminance percentiles: the working tonal range. */
  p5: number
  p95: number
  /** Fraction of pixels crushed to black / blown to white. */
  clipLow: number
  clipHigh: number
  meanSat: number
  /** Average chroma offset of near-neutral pixels: + = warm, - = cool. */
  castWarm: number
  /** + = magenta, - = green. */
  castTint: number
  /** Five dominant colours as hex, most common first. */
  palette: string[]
}

/** One body found in the frame, and what its limbs are doing. */
export interface BodyInfo {
  /** Bounding box in 0..1 image coordinates. */
  x: number
  y: number
  w: number
  h: number
  /** Gesture measurements, 0..100 each, in the order of GESTURE_CUES in gesture.ts. */
  g: number[]
}

export type ShotType = 'close-up' | 'medium' | 'wide' | 'group' | 'detail'

export interface Analysis {
  /** Sharpness of the sharpest regions (what was focused on), raw value. */
  sharpness: number
  /** 64-bit difference hash as 16 hex chars, for near-duplicate grouping. */
  hash: string
  color: ColorStats
  faces: FaceInfo[]
  shotType: ShotType
  /** The bodies in the frame and their gestures. Absent for frames measured before gestures were read. */
  bodies?: BodyInfo[]
  /** Composition readings from the photo diagnosis, taken for the strongest frames of each moment. */
  diag?: { merged?: number; attention?: number; pull?: number }
}

export type Decision = 'pick' | 'reject' | null
export type Suggestion = 'pick' | 'alternate' | 'reject'

export type MomentTag = 'laugh' | 'joy' | 'connection' | 'embrace' | 'peak' | 'rare'

export interface Score {
  /** Craft and moment combined by the project's balance, 0..100. */
  overall: number
  /** Technical quality: focus, eyes, exposure. */
  craft: number
  /** What the frame carries emotionally. null when it cannot be judged (no faces, no read). */
  moment: number | null
  focus: number
  exposure: number
  /** null when there are no faces. */
  faces: number | null
  /** How sharp the eyes are against like-sized faces of the shoot, 0..100; absent when there are no faces. */
  eyes?: number
  /** Plain-language reasons about craft. */
  notes: string[]
  /** Plain-language reasons about the moment. */
  momentNotes: string[]
  tags: MomentTag[]
  warnings: Warning[]
  /** Technically imperfect, but the moment may be worth more than the flaw. */
  gem: boolean
  /** The strongest emotion read in the frame, and how strongly it shows (0..1). */
  emotion?: { name: string; intensity: number }
  /** The emotion read on each face, in the order of the analysis' faces; null for a face at rest. */
  faceEmotions?: (string | null)[]
  /** How much the style values the emotions shown, -1..1. */
  emotionValue?: number
  /** The strongest gesture read in the frame, and how strongly it shows (0..1). */
  gesture?: { name: string; intensity: number }
  /** What is happening in the frame, in a sentence, as far as the app can tell by itself. */
  happening?: string
  /** What is happening, as words: Claude's where it has looked, else what the app recognises from what Claude taught it. */
  happens?: string[]
  /** Names of the key people the app believes are in the frame. */
  keyPeople?: string[]
  /** What the frame brings (emotion, gesture, a key person, a rare moment...) and what is wrong with it. */
  assets?: string[]
  flaws?: string[]
  /** How the photographer's past choices weigh this frame's mistakes against what it brings. */
  tradeoff?: string
  /** Belongs to a chapter the style says must not be missed. */
  must?: boolean
  /** The overall score from the built-in rules alone, before the learned taste is mixed in. */
  rules?: number
  /** How likely the photographer is to keep it, 0..100, learned from their own decisions. */
  learned?: number
  /** The measurements that most moved the learned figure. */
  learnedWhy?: string[]
}

/** One chapter of the story a shoot of this kind is expected to tell. */
export interface Beat {
  name: string
  /** A chapter the shoot must not come back without. */
  must?: boolean
  /** What makes a frame from this chapter worth keeping. */
  look: string
}

/**
 * What a set of chosen photographs has in common, measured on-device. Built
 * from a photographer's gallery or from the user's own picks.
 */
export interface StyleProfile {
  count: number
  /** Share of frames with at least one face. */
  facesShare: number
  /** Mean joy and closeness (0..1) among frames with faces. */
  expression: number
  connection: number
  laughShare: number
  /** Share of frames with faces where eyes are closed or lowered: chosen anyway. */
  closedEyesShare: number
  shotTypes: Record<ShotType, number>
  luma: number
  contrast: number
  saturation: number
  warmth: number
}

/** What Claude distilled from looking at a reference gallery. */
export interface StyleEssence {
  summary: string
  /** How this photographer seems to choose. */
  principles: string[]
  lookFor: string[]
  forgive: string[]
  usage?: Usage
}

/** Something a culling profile has learned from. */
export interface StyleSource {
  name: string
  kind: 'gallery' | 'own-picks'
  count: number
  addedAt: number
}

/**
 * A culling profile: a feeling to cull for. It holds the words that describe
 * the atmosphere and everything learned from the galleries and picks added to
 * it. Shared by all projects. (Called "Style" in code.)
 */
export interface Style {
  id: string
  name: string
  /** What this style is after, as tags: atmosphere words and emotions, e.g. "intimate", "trust", "pain". They steer the cull. */
  tags: string[]
  /** What works against a picture in this style, as tags, e.g. "posed smile". */
  avoid?: string[]
  /** The feeling in a sentence or two, in the photographer's words. */
  feeling: string
  /** The broad kind of work it belongs to, which sets sensible starting weights. */
  family: Genre
  /** The chapters a shoot in this style should contain; some are marked as not to be missed. */
  chapters: Beat[]
  /** How much this style values each emotion, -1..1. Emotions not listed take the family's default. */
  emotions: Record<string, number>
  /** What the photographer's own decisions in this style say about each emotion: lift -1..1 over n frames. */
  emotionLift?: Record<string, { w: number; n: number }>
  /** How much the moment counts against craft in this style, 0..1. */
  balance: number
  /** Markers: what to look for, and what to forgive, in this style. */
  lookFor: string[]
  forgive: string[]
  createdAt: number
  sources: StyleSource[]
  /** What the added photographs have in common. null until something is added. */
  profile: StyleProfile | null
  /** Ids of the sample thumbnails kept for display and for the essence. */
  samples: string[]
  essence?: StyleEssence
  /** How many photographs the profile held when the essence was distilled. */
  essenceCount?: number
}

/** What the app has learned across projects. */
export interface Learned {
  styles: Style[]
  /** The craft/moment balance that matched the user's own choices, per kind of shoot. */
  balance: Partial<Record<Genre, { value: number; projects: number }>>
  /** True once the starter profiles have been created (so deleting them sticks). */
  seeded?: boolean
  /** True once the starter shoot styles of the second generation have been created. */
  seededStyles?: boolean
  /** Per style, per project: what that project's decisions said about each emotion. */
  lifts?: Record<string, Record<string, Record<string, { w: number; n: number }>>>
}

/** A picture editor's reading of one frame (from the optional AI read). */
export interface NarrativeRead {
  beat: string
  /** The emotion Claude saw in the frame, in a word or two. */
  emotion?: string
  /** 0..10: how much the frame carries emotionally and for the story. */
  moment: number
  gem: boolean
  note: string
  /** What is happening in the frame, in one plain sentence. */
  what?: string
  /** What is happening, as two to five lowercase words or short phrases ("first dance", "toast"). */
  tags?: string[]
  /** The gesture that carries the frame, if one does. */
  gesture?: string
}

/** Someone who appears in a shoot. Belongs to one project: faces are told apart, never identified. */
export interface Person {
  id: string
  /** What the photographer calls them: "bride", "Marta", "the duke". Empty until named. */
  name: string
  /** A key person: frames of them count for more, and the story should not come back without them. */
  key: boolean
  /** A few faces known to be theirs (id vectors), and what they wore. */
  faces: number[][]
  wear: number[][]
  /** Faces the photographer said are not this person: they keep similar faces away. */
  not?: { id: number[]; wear: number[] }[]
  /** A small picture of them, as a data URL. */
  thumb?: string
}

/** One re-estimate of a culled project: how well today's app would have predicted the decisions made in it. */
export interface Estimate {
  at: number
  /** Decided frames it was measured on. */
  frames: number
  /** Share of moments where the app's keeper is a frame the photographer kept: at the time of deciding, and now. */
  then: number | null
  now: number
  /** Moments compared. */
  moments: number
}

export type Warning = 'blink' | 'glance' | 'soft' | 'soft-face' | 'clipped' | 'dark' | 'misfire' | 'blurred'

export interface Shot {
  id: string
  /** Absolute path to the original file on disk. Never modified. */
  path: string
  name: string
  /** Capture time in ms since epoch (camera clock). */
  time: number
  width: number
  height: number
  iso?: number
  shutter?: string
  aperture?: number
  focal?: number
  lens?: string
  camera?: string
  /** Which camera body took it (model plus serial number), for clock correction. */
  body?: string
  analysis?: Analysis
  score?: Score
  sceneId?: number
  stackId?: number
  suggestion?: Suggestion
  read?: NarrativeRead
  /** Why the photographer rejected it, in their words (REJECT_REASONS labels or their own). */
  why?: string[]
  /** Who each face is (a Person id, or null), in the order of the analysis' faces. */
  people?: (string | null)[]
  /** Indices of faces the photographer assigned to a person by hand: left alone when people are found again. */
  peopleSet?: number[]
  /** What is happening, in the photographer's own words, where they have said so. */
  tags?: string[]
  /** The chapter of the story this frame belongs to, when the photographer has said so. */
  chapter?: string
  decision: Decision
  /** How the decision was made: by hand, or by accepting a suggestion. */
  decidedBy?: 'manual' | 'accepted'
  /** What was being suggested when the decision was made. */
  suggestedThen?: Suggestion
  /** Decided while no suggestion was shown for its burst. */
  blind?: boolean
  rating: number
  /** Set when the file could not be read or analysed. */
  error?: string
  /** What Claude proposed for this frame through the Claude connection: a proposal only, until accepted. */
  claude?: ClaudeMark
  /** What Claude said when it compared this frame's burst side by side at preview size (a close call). */
  compare?: CompareMark
  /** The rating and label Sift wrote to the sidecar at hand-off, to tell later Lightroom changes from its own. */
  sent?: { rating: number; label: string | null; at: number }
  /** What became of the decision after the cull: confirmed by a later rating, dropped or rescued in Lightroom. */
  later?: LaterOutcome
}

/** What a decision turned out to be once the photographer had edited in Lightroom. */
export interface LaterOutcome {
  outcome: 'confirmed' | 'dropped' | 'rescued'
  rating: number | null
  label: string | null
  at: number
}

/** Claude's side-by-side verdict on one frame of a close-call burst. */
export interface CompareMark {
  /** The frame Claude would keep from the burst. */
  chosen: boolean
  /** A second frame also worth keeping: a different picture, not a near copy. */
  second?: boolean
  /** Why, in a sentence, for the chosen and second frames; what holds it back for the others. */
  note?: string
  confidence?: 'low' | 'medium' | 'high'
  /** Compared after the photographer had decided something in the burst: not counted for or against Claude. */
  afterDecision?: boolean
  at: number
}

/** A pick or reject Claude proposed while helping to cull. It never counts as the photographer's own choice. */
export interface ClaudeMark {
  decision: 'pick' | 'reject'
  /** Why, in a sentence, as Claude put it. */
  note?: string
  /** Claude was not sure: worth the photographer's own look. */
  unsure?: boolean
  at: number
  /** Made after the photographer had decided the frame: a second opinion, not counted for or against Claude. */
  afterDecision?: boolean
}

/** One proposal sent by Claude: clear removes its earlier proposal. */
export interface ClaudeMarkInput {
  id: string
  decision: 'pick' | 'reject' | 'clear'
  note?: string
  unsure?: boolean
}

export interface StoryAdvice {
  summary: string
  sequence: { shotId: string; role: string; why: string }[]
  cut: { shotId: string; why: string }[]
  gaps: string[]
  lesson: string
  usage?: Usage
}

export interface Usage {
  model: string
  inputTokens: number
  /** Part of inputTokens that was served from the API's cache (billed at a tenth). */
  cachedTokens?: number
  outputTokens: number
  costUsd: number
}

export interface Project {
  id: string
  name: string
  genre: Genre
  createdAt: number
  updatedAt: number
  brief: Brief
  folder: string | null
  shots: Shot[]
  /** Seconds of inactivity that start a new scene. */
  sceneGapSec: number
  /** How much the moment counts against craft when suggesting keepers, 0..1. */
  balance: number
  /** The chapters this shoot should contain. */
  storyPlan: Beat[]
  /** Running total spent on editor's reads for this project. */
  readCostUsd: number
  /** Seconds to add to each camera body's clock so that two cameras line up. */
  clockOffsets: Record<string, number>
  /** The shoot style this project is culled with. */
  styleIds: string[]
  /** Faster analysis for very large shoots: smaller focus measurement, no second look for small faces. */
  fastImport?: boolean
  storyOrder: string[]
  storyAdvice?: StoryAdvice
  /** The people of this shoot, as far as the app has told them apart. */
  people?: Person[]
  /** Re-estimates of this project over time. */
  estimates?: Estimate[]
  /** What Claude noted while working on the shoot through the Claude connection, oldest first. */
  journal?: { at: number; text: string }[]
  /** Series colour matching: chosen anchors, the master look, and the runs written to sidecars. */
  colourMatch?: ColourMatch
}

/** One run of colour matching written into sidecars; it can be undone as a whole. */
export interface MatchRun {
  id: string
  at: number
  sceneIds: number[]
  /** RAW files whose sidecars the run wrote. */
  paths: string[]
  /** The first run of a project is a sample: one scene, to check in Lightroom before the rest. */
  sample: boolean
  undone?: boolean
}

export interface ColourMatch {
  /** The anchor chosen by hand for a scene (scene id to shot id); otherwise the app picks one. */
  anchors: Record<number, string>
  /** RAW file whose edit is the master look for scenes whose anchor is not edited. */
  master: string | null
  runs: MatchRun[]
}

export interface ProjectSummary {
  id: string
  name: string
  genre: Genre
  client: string
  updatedAt: number
  shotCount: number
  pickCount: number
}

export interface Settings {
  hasApiKey: boolean
  model: string
  /** The first-run guide: the step reached, and whether it was finished or put away. */
  guide: { step: number; done: boolean }
  /** Ask why when a frame is rejected (a row of reasons appears; a key answers it). */
  askWhy: boolean
  /** Claude (the desktop app or Claude Code) may use Sift while it is open. */
  claudeLink: boolean
}

/** How the Claude connection stands, for the Settings page. */
export interface ClaudeLinkStatus {
  on: boolean
  /** The entry to add under mcpServers in Claude's configuration. */
  config: { command: string; args: string[]; env: Record<string, string> }
  /** Where the Claude desktop app keeps its configuration, if it was found. */
  configFile: string | null
  /** Sift is already listed there. */
  installed: boolean
}

/** A question the main process asks the studio window on Claude's behalf. */
export type ClaudeAsk =
  | { id: number; kind: 'frames'; projectId: string }
  | { id: number; kind: 'mark'; projectId: string; marks: ClaudeMarkInput[] }
  | { id: number; kind: 'act'; action: ClaudeAction }

/** Work Claude can start in the studio window. Each answers with a summary, or { error }. */
export type ClaudeAction =
  | { do: 'open'; projectId: string }
  | { do: 'import'; folder: string; name?: string; style?: string; projectId?: string }
  | { do: 'reestimate'; projectId: string }
  | { do: 'progress' }
  | { do: 'brief'; projectId: string; brief: Partial<Brief> }
  | { do: 'check'; projectId: string }
  | { do: 'journal'; projectId: string; text: string }
  | { do: 'taste' }
  /** The ratings and labels written at a hand-off, kept to tell later Lightroom changes from Sift's own. */
  | { do: 'sent'; projectId: string; items: XmpItem[] }

export interface UpdateStatus {
  current: string
  hasToken: boolean
  dataFolder: string
  latest?: { version: string; notes: string; published: string; assetId: number; size: number }
  error?: string
}

export interface ScannedFile {
  path: string
  name: string
  size: number
}

export interface ExtractResult {
  /** media:// URL of the embedded preview JPEG, ready for the renderer. */
  url: string
  /** EXIF orientation (1..8) the renderer still has to apply itself. */
  applyOrientation: number
  meta: Pick<Shot, 'time' | 'iso' | 'shutter' | 'aperture' | 'focal' | 'lens' | 'camera' | 'body'>
}

export interface XmpItem {
  path: string
  rating: number
  label: string | null
}

/** What Lightroom already holds for a photo, as read from its sidecar. */
export interface DevelopInfo {
  path: string
  /** The sidecar carries develop settings (someone edited the photo and saved them to the file). */
  edited: boolean
  exposure: number | null
  whiteBalance: string | null
  temperature: number | null
  tint: number | null
}

/** One sidecar to write, as the main process carries it out. */
export interface MatchJob {
  /** The RAW whose sidecar is written. */
  path: string
  /** Copy the develop settings of this RAW's sidecar (null: write the exposure only). */
  from: string | null
  /** Leave white balance as shot instead of copying it (a master look from another scene's light). */
  keepWhiteBalance: boolean
  /** The exposure to write, in stops. */
  exposure: number
}

export interface ExportResult {
  written: number
  failed: { path: string; error: string }[]
}

export interface StudioApi {
  projects: {
    list(): Promise<ProjectSummary[]>
    load(id: string): Promise<Project>
    /** `analysisChanged` says the measurements changed too, so the (large) analysis file is rewritten. */
    save(project: Project, analysisChanged?: boolean): Promise<void>
    remove(id: string): Promise<void>
  }
  pickFolder(): Promise<string | null>
  /** Lets the user choose one image file of any kind. */
  pickImage(): Promise<string | null>
  /** Asks where to save, then writes the text. Returns the path, or null if cancelled. */
  saveText(defaultName: string, content: string): Promise<string | null>
  /** Writes several files (masks) into a folder. Files that already exist are left alone. */
  saveFiles(folder: string, files: { name: string; data: ArrayBuffer }[]): Promise<ExportResult>
  /** `anyImage` also lists PNG and WebP, for reference galleries saved from the web. */
  scan(folder: string, anyImage?: boolean): Promise<ScannedFile[]>
  learned: {
    get(): Promise<Learned>
    save(learned: Learned): Promise<void>
    /** Deletes the sample thumbnails of a removed style. */
    removeSamples(styleId: string): Promise<void>
  }
  extract(projectId: string, shotId: string, path: string): Promise<ExtractResult>
  savePreview(projectId: string, shotId: string, preview: ArrayBuffer, thumb: ArrayBuffer): Promise<void>
  exportXmp(items: XmpItem[]): Promise<ExportResult>
  /** Series colour matching: develop settings in XMP sidecars. */
  develop: {
    /** What each RAW's sidecar holds of Lightroom's develop settings. */
    read(paths: string[]): Promise<DevelopInfo[]>
    /** Writes the jobs, backing up every sidecar first. */
    apply(projectId: string, runId: string, jobs: MatchJob[]): Promise<ExportResult>
    /** Puts back every sidecar a run changed. */
    undo(projectId: string, runId: string): Promise<ExportResult>
  }
  copySelects(paths: string[], dest: string): Promise<ExportResult>
  reveal(path: string): Promise<void>
  /** Named stores of what the app has learned (emotions, ...), opaque to the main process. */
  data: {
    get(name: string): Promise<unknown>
    save(name: string, value: unknown): Promise<void>
  }
  /** The stored examples the taste model is trained on (opaque to the main process). */
  learning: {
    get(): Promise<unknown>
    save(data: unknown): Promise<void>
  }
  /** What has been learned from photographs the user provided for training (opaque to the main process). */
  training: {
    get(): Promise<unknown>
    save(data: unknown): Promise<void>
  }
  /** Star ratings and colour labels already given to photos, from their sidecars or the files themselves. */
  readRatings(paths: string[]): Promise<{ path: string; rating: number | null; label: string | null }[]>
  /** What the optional Claude advice has cost, by month (YYYY-MM) in US dollars. */
  spend(): Promise<Record<string, number>>
  settings: {
    get(): Promise<Settings>
    set(patch: { apiKey?: string; model?: string; guide?: Settings['guide']; askWhy?: boolean; claudeLink?: boolean }): Promise<Settings>
  }
  /** Letting Claude use Sift: how it stands, adding Sift to the Claude desktop app, and answering Claude's questions. */
  claude: {
    status(): Promise<ClaudeLinkStatus>
    install(): Promise<ClaudeLinkStatus>
    onAsk(fn: (ask: ClaudeAsk) => void): () => void
    answer(id: number, value: unknown): Promise<void>
  }
  /** Opens the workshop window (what the app has learned, and training), at a section if given. */
  openWorkshop(section?: string): Promise<void>
  /** Brings the main window forward. */
  focusStudio(): Promise<void>
  /** Called when another window saved a store ('emotions', 'learned', 'project:<id>'...). Returns an unsubscribe. */
  onChanged(fn: (name: string) => void): () => void
  /** The workshop window is asked to show a section. */
  onWorkshopGo(fn: (section: string) => void): () => void
  version(): Promise<string>
  update: {
    check(): Promise<UpdateStatus>
    setToken(token: string): Promise<void>
    /** Downloads and installs; the app restarts into the new version. */
    download(assetId: number): Promise<void>
    onProgress(fn: (share: number) => void): () => void
    /** Asks for a downloaded installer and runs it. False if cancelled. */
    installFile(): Promise<boolean>
  }
  backup: {
    /** Asks for a folder and copies everything learned and decided into it. Returns the backup folder, or null. */
    save(): Promise<string | null>
    /** Asks for a backup folder and restores from it. Returns the number of files, or null if cancelled. */
    restore(): Promise<number | null>
    reveal(): Promise<void>
    /** Saves what has been learned to the data folder, just before something wipes it. Returns the backup's name. */
    safety(reason: string): Promise<string>
    /** The automatic learning backups, newest first. */
    list(): Promise<{ name: string; at: number; reason: string }[]>
    /** Puts one of them back, and reloads. Returns the number of files. */
    restoreNamed(name: string): Promise<number>
  }
  ai: {
    story(req: StoryRequest): Promise<StoryAdvice>
    read(req: ReadRequest): Promise<ReadResult>
    compare(req: CompareRequest): Promise<CompareResult>
    essence(req: EssenceRequest): Promise<StyleEssence>
    nameFaces(req: NameFacesRequest): Promise<NameFacesResult>
    developStyle(req: DevelopStyleRequest): Promise<StyleProposal>
    atmosphere(req: AtmosphereRequest): Promise<AtmosphereAdvice>
    /** Claude reads what the app has collected and proposes how it should shape the cull. */
    tune(req: TuneRequest): Promise<TuneResult>
  }
}

/** Everything the app has learned, summarised as text (no photographs), with the names Claude may refer to. */
export interface TuneRequest {
  digest: string
  allowed: {
    /** Measurements of the taste model, by key, with what they mean. */
    features: { key: string; meaning: string }[]
    flaws: string[]
    assets: string[]
    /** Entries of the mistakes-and-assets ledger that can be switched off. */
    ledgerKeys: string[]
    styles: { id: string; name: string }[]
  }
}

export type Confidence = 'low' | 'medium' | 'high'

/** What Claude proposes after reviewing the collected data. Nothing is applied until the photographer approves it. */
export interface TuneResult {
  reading: string
  priors: { feature: string; weight: number; confidence: Confidence; why: string }[]
  forgive: { flaw: string; asset: string | null; factor: number; confidence: Confidence; why: string }[]
  exclude: { key: string; why: string }[]
  styles: { styleId: string; emotions: { name: string; weight: number; why: string }[]; balance: number | null; why: string }[]
  questions: string[]
  usage?: Usage
}

export interface StoryRequest {
  projectId: string
  genre: Genre
  brief: Brief
  /** What the app has learned about this photographer so far, in plain text. */
  context?: string
  frames: { shotId: string; scene: number; time: string; shotType: ShotType; faces: number; picked: boolean }[]
}

/** Asks Claude what emotion each of a set of faces shows. */
export interface NameFacesRequest {
  /** Small JPEGs of faces, as base64 without the data-URL prefix. */
  faces: { id: string; jpeg: string }[]
  /** Emotions the app already knows, to be reused where they fit. */
  vocabulary: { name: string; description: string }[]
  /** What kind of work these faces come from, so that names fit it. */
  context: string
}

export interface NameFacesResult {
  names: { id: string; emotion: string; description: string; valence: number; arousal: number }[]
  usage: Usage
}

/** Asks Claude to develop or refine a shoot style. */
export interface DevelopStyleRequest {
  name: string
  family: Genre
  /** The style as it stands, in plain text. */
  current: string
  /** What the photographer's own work in this style shows, in plain text; empty for a new style. */
  evidence: string
  vocabulary: string[]
  /** Frames the photographer kept in this style, to look at. */
  samples?: { cacheId: string; shotIds: string[] }
}

export interface StyleProposal {
  feeling: string
  tags: string[]
  chapters: Beat[]
  emotions: { name: string; weight: number; why: string }[]
  lookFor: string[]
  forgive: string[]
  balance: number
  /** What changed and why, for the photographer to read before accepting. */
  notes: string
  usage?: Usage
}

/** Asks Claude how a look could be shaped to carry a shoot's concept. */
export interface AtmosphereRequest {
  concept: string
  /** The look as measured, in plain sentences. */
  measured: string
  /** A JPEG of the photo the look is for, as base64 without the data-URL prefix. */
  jpeg: string
}

/** A look described by the handful of controls it is made of. */
export interface LookParams {
  /** Black point 0..0.15 and white point 0.85..1. */
  blackLift: number
  whiteHold: number
  /** Midtone contrast, -0.4 (flatter) .. 0.4 (steeper). */
  contrast: number
  /** Tint of shadows, midtones and highlights: hue 0..360 and strength 0..40. */
  shadowHue: number
  shadowStrength: number
  midHue: number
  midStrength: number
  highlightHue: number
  highlightStrength: number
  /** Colourfulness, 0.5 (muted) .. 1.5 (vivid). */
  saturation: number
}

export interface AtmosphereAdvice {
  reading: string
  moves: { what: string; why: string }[]
  look: LookParams
  usage?: Usage
}

export interface EssenceRequest {
  styleId: string
  name: string
  samples: string[]
  /** The measured profile, in words. */
  facts: string
}

export interface ReadRequest {
  projectId: string
  genre: Genre
  brief: Brief
  beats: Beat[]
  /** The feeling being culled for and what the active profile has learned, if any. */
  styleNotes: string
  /** Emotions the app already knows by name, so that Claude reuses them where they fit. */
  emotions: string[]
  /** Gestures and "what is happening" words the app already knows, to be reused where they fit. */
  gestures?: string[]
  happenings?: string[]
  /** What the app has learned about this photographer and what they have chosen so far, in plain text. */
  context?: string
  frames: { shotId: string; scene: number; time: string; shotType: ShotType; flaws: string; people?: string; decided?: string }[]
}

export interface CompareRequest {
  projectId: string
  genre: Genre
  brief: Brief
  styleNotes: string
  /** What the app has learned about this photographer, in plain text. */
  context?: string
  /** Close-call bursts: their frames, strongest first by Sift's own score. */
  bursts: { frames: { shotId: string; flaws: string; people?: string }[] }[]
}

export interface CompareResult {
  marks: Record<string, Omit<CompareMark, 'at'>>
  usage: Usage
}

export interface ReadResult {
  reads: Record<string, NarrativeRead>
  usage: Usage
}

/** Reasons offered when a frame is rejected, in key order (1..9, 0). The photographer can add their own. */
export const REJECT_REASONS = [
  'eyes closed or looking away',
  'out of focus',
  'bad expression',
  'awkward pose',
  'distracting background',
  'light or exposure',
  'composition',
  'unflattering',
  'nothing happens',
  'a better take exists'
]
/** A reason that says nothing about the frame itself, only that a sibling was better. */
export const RELATIVE_REASON = 'a better take exists'

export const RAW_EXTENSIONS = ['arw', 'raf', 'cr2', 'cr3', 'nef', 'dng', 'orf', 'rw2', 'pef', 'srw']
export const IMAGE_EXTENSIONS = [...RAW_EXTENSIONS, 'jpg', 'jpeg']
export const WEB_EXTENSIONS = ['png', 'webp']
/** Styles keep their sample thumbnails in a cache folder named like a project. */
export const styleCacheId = (styleId: string): string => `style-${styleId}`

export const MODELS: { id: string; label: string; inPerM: number; outPerM: number }[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 — best advice', inPerM: 4, outPerM: 20 },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 — cheaper', inPerM: 2, outPerM: 10 },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 — cheapest', inPerM: 0.1, outPerM: 0.5 }
]
export const DEFAULT_MODEL = MODELS[0].id

export function emptyBrief(): Brief {
  return {
    summary: '',
    client: '',
    clientAsk: '',
    intention: '',
    moodWords: '',
    references: '',
    deliverables: '',
    targetCount: 0,
    deadline: ''
  }
}
