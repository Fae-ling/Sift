# Sift: map of the app

What exists today, where it lives, and how the parts talk to each other. For what
the app is and how its learning parts fit together, see `CONCEPT.md`; for what
comes next, `ROADMAP.md`.

## Principles

1. **Local first, free by default.** Anything that can be measured runs on the user's
   machine. Paid AI is opt-in, per action, with an estimate before and the cost after.
2. **Suggest, don't decide.** Every suggestion carries its reason. The app never changes
   a photograph and never makes a final choice.
3. **One project, several phases**, all reading and writing the same project.
4. **Originals are untouchable.** The app reads source files and writes only its own
   data folder, XMP sidecars, and files the user explicitly saves.

## Screens

There are two windows. The **studio** (main window) holds the work: projects, the
five steps, the tools, Settings, and the setup guide (`views/Guide.tsx`) on first
start. The **workshop** (`#workshop` in the same renderer, opened from the studio's
sidebar) holds what the app has learned and the training. Each window has its own
state; when one saves a store, the main process tells the other (`changed`), which
reloads it without saving back (`reloadChanged`).

| Screen | File | What the user does there |
| --- | --- | --- |
| Projects | `views/Projects.tsx` | Create, open, delete projects |
| 1 Brief | `views/Brief.tsx` | Kind of shoot, client ask, intention, mood, story plan |
| 2 Import | `views/Import.tsx` | Point at a folder; analysis; scene gap; camera clocks |
| People | `views/People.tsx` | The people of the shoot: naming, key people, joining duplicates, coverage |
| 3 Cull | `views/Cull.tsx` | Decide per moment: ultrafast cull, filters, compare, undo, style, balance, teaching emotions on faces, scene chapters, Cull with Claude |
| 4 Story | `views/Story.tsx` | Sequence picks, chapter coverage, "Your eye", picture editor's opinion |
| Match colour | `views/Match.tsx` | One anchor per scene, edited in Lightroom, copied to the scene's picks with brightness evened out (`analysis/match.ts`, `src/main/develop.ts`); one scene as a sample first; undo per run |
| 5 Hand off | `views/Export.tsx` | Ratings and labels to XMP; copy picks; learn from the Lightroom edit afterwards |
| Workshop: overview | `views/Workshop.tsx` | Everything learned at a glance; re-estimate all projects |
| Workshop: your eye, gestures, words, mistakes and reasons, Claude | `views/Workshop.tsx` | Look through what was learned; remove it or switch it off |
| Workshop: review with Claude | `views/Review.tsx` | See what Claude is sent; ask for a review; approve proposals; see whether they helped; remove guidance |
| Workshop: teach with photos | `views/Training.tsx` | Past shoots (`PastShootForm`), finished work, before/after pairs; training log |
| Workshop: shoot styles | `views/Profiles.tsx` | Kinds of work: chapters, must-haves, emotion weights, markers; Claude development |
| Workshop: emotions | `views/Emotions.tsx` | What the app reads on faces; naming expressions; removing single examples |
| Look extractor | `views/Look.tsx` | A reference photo's look as LUT or Lightroom preset |
| Learn | `views/Learn.tsx` | Articles (`knowledge/index.ts`) |
| Settings | `views/Settings.tsx` | API key, model, spend |

## Processes

```
┌──────────────────── renderer (React) ────────────────────┐      ┌──────── main (Node) ────────┐
│ views/        the screens above                          │ IPC  │ store     projects, learned, │
│ store.ts      project state, autosave, undo, learning    │◄────►│           learning, spend,   │
│ analysis/     everything measured (table below)          │      │           settings           │
│ knowledge/    Learn library                              │      │ ingest    ExifTool, previews │
│ components/   Thumb, Scopes, cost helpers                │      │ exporter  XMP, copies, masks │
│                                                          │      │ develop   develop settings   │
└───────────────────────────────────────────────────────────┘      │ ai        Claude API         │
                                                                   └──────────────────────────────┘
```

- The renderer never touches the file system or the network. It calls the narrow API
  in `src/preload`, typed in `src/shared/types.ts` (`StudioApi`).
- `media://` serves cached previews and can only read inside the app's data folder.
- The API key lives in the main process, encrypted by the operating system.

## What is measured, and by what

| Module (`src/renderer/src/analysis/`) | Does | Model |
| --- | --- | --- |
| `image.ts` | Decode, orient, resize; focus (Laplacian variance); eye sharpness on the full picture with the eye band scaled to a standard width; difference hash | none |
| `color.ts` | Tone and colour statistics, palette, harmony | none |
| `faces.ts` | Faces: eyes (and the gap between the lids, to tell a glance from a blink), smile, laugh, head turn, eye sharpness, cheek colour; eye and lip outlines; people boxes for small faces | MediaPipe Face Landmarker, EfficientDet-Lite0 |
| `segment.ts` | Person, skin (face / body), hair, clothes masks | MediaPipe selfie multiclass |
| `grouping.ts` | Scenes, stacks (fingerprint, a quick pan or zoom kept in its burst, people coming or going), camera clock correction; the burst rule fitted to the photographer's own splits and joins | fitted locally |
| `scoring.ts` | Craft (with composition), emotion weighed by style, rarity, must-have chapters, suggestions, hidden gems, misfires, ultrafast cull; how many frames a moment earns (second keepers, repeats across bursts, the photographer's keep rate) | none |
| `emotion.ts` | The emotion machine: concepts over 51 face measurements, teaching, pointers for unnamed expressions | prototypes, taught locally |
| `body.ts` | Bodies and their joints; numbers that tell one face from another; hair and clothes colour | MediaPipe Pose Landmarker (lite), MobileNet V3 image embedder |
| `gesture.ts` | The gesture machine: 16 body measurements, named gestures, teaching | prototypes, taught locally |
| `people.ts` | Gathers alike faces into people within one shoot; joining, removing, key people; learns how alike faces must be from the photographer's corrections, tested on held-back ones | fitted locally |
| `describe.ts` | The sentence saying what is happening; what a frame brings and what is against it | none |
| `knowledge.ts` | What Claude's descriptions taught (words tied to measurements); the ledger of mistakes against assets; the record with Claude; the briefing Claude is given | prototypes and counts, learned locally |
| `guidance.ts` | Claude's review: the digest of everything collected, turning its answer into proposals, the guidance in use (starting weights, forgiveness rules) | none |
| `estimate.ts` | Re-estimating a culled project: calls right then and now, frames worth another look | none |
| `style.ts` | Shoot styles: chapters, emotion weights and how decisions shift them, measured profile, atmosphere words | none |
| `learner.ts` | The photographer's taste: examples, training, held-back self-check | linear model, trained locally |
| `compare.ts` | Close calls: undecided bursts whose best frames are within 10 points, or where rules and taste disagree, for Claude to compare side by side | none |
| `outcome.ts` | What became of a decision after the cull: confirmed, dropped or rescued in Lightroom; the photographer's final word | none |
| `scorecard.ts` | How often Sift's suggestions, Claude's proposals and the in-app reads made the photographer's own calls: missed keepers, wasted picks, per moment | none |
| `training.ts` | Personal norms, editing habits, house look, feedback; turns them into limits | none |
| `reading.ts` | Runs the whole diagnosis on one preview (used by the cull and Training) | uses the above |
| `look.ts` | Look extraction: curve, zone tints, saturation; LUT and preset writers | none |
| `diagnose.ts` | Attention, distractions, three masses, outline separation, skin evenness and colour, background clutter and colour families, findings | none |
| `pipeline.ts` | Import of one photo: preview, thumbnail, measurements | uses the above |

Models are downloaded by `scripts/fetch-models.mjs` on `npm install` and shipped with
the app in `out/renderer/mediapipe`.

## Data on disk (`<userData>/`)

| Path | Holds |
| --- | --- |
| `projects/<id>/project.json` (+ `.bak.json`) | Brief, story plan, decisions, advice. Small, rewritten often; scores are recomputed on open |
| `projects/<id>/cache/` | Preview (1600 px) and thumbnail per shot |
| `projects/<id>/match-backups/<run>/` | Copies of the sidecars a colour-matching run changed, and its manifest; removed when the run is undone |
| `projects/<id>/analysis.json` | Measurements of every frame, rewritten only when they change |
| `projects/style-<id>/cache/` | Sample thumbnails of a shoot style |
| `projects/look/` | Scratch previews for the look extractor |
| `learned.json` | Shoot styles and what each has learned |
| `emotions.json` | Emotion concepts, their examples, unnamed expressions waiting for a name |
| `gestures.json` | Gesture concepts and their examples |
| `guidance.json` | Claude's reviews, what was approved from each, and the guidance in use |
| `knowledge.json` | Words for what is happening with their examples; per project, the ledger of mistakes against assets and the record with Claude; advice acted on |
| `learning.json` | Examples of the photographer's decisions, per project |
| `training.json` | Norms of finished photographs, editing habits, house look, feedback, log |
| `spend.json` | What Claude has cost, by month |
| `update.json` | The GitHub token for updates, encrypted |
| `backups/` | Copies of all of the above (`src/main/backups.ts`): `auto-<ms>` daily when something changed (last 7 days, then one per week for 4 weeks), `before-update-<version>-<ms>` (newest 3), `before-restore-<ms>` (newest 2). A folder without `sift-backup.txt` is unfinished and is removed. Files unchanged since the previous backup are hard-linked to its copy (copied where linking fails), so a backup costs only what changed |
| `settings.json` | Model choice; encrypted API key |

## Calls to Claude (`src/main/ai.ts`)

| Call | Sends | Returns |
| --- | --- | --- |
| `read` (Cull with Claude) | Thumbnails of 1 to 3 frames per moment, brief, story plan, style, known emotions, gestures and words, who is in each frame, what was already decided, and the briefing | Chapter, emotion, moment score, gem flag, note, a sentence saying what is happening, words for it, the gesture |
| `compare` (Close calls) | Previews (1600 px) of up to 4 frames of each close-call burst, side by side, 3 bursts per call; brief, style, the briefing | The frame to keep, an optional second, a note per frame, confidence |
| `story` | Thumbnails of picks, brief, the briefing | Sequence, cuts, gaps, a lesson |
| `nameFaces` | Small crops of faces the app could not name, the known emotions | An emotion per face, new ones with a description |
| `developStyle` | A style as it stands, evidence from the photographer's culling, optionally kept frames | Chapters, emotion weights, markers, balance, notes |
| `atmosphere` | One photo, the measured look, the concept | How to shape the look, as words and as numbers |
| `essence` | Up to 36 thumbnails of a gallery, measured facts | How that photographer chooses |
| `tune` (Review with Claude) | A text digest of everything collected: decisions, the taste model and its self-check, kept-against-not-kept means of every measurement, the ledger, reject reasons, Claude's record, styles, emotions. No images, no names | A reading, starting weights, forgiveness rules, things to stop using, style changes, questions (high effort) |

All use structured output, report their cost, and add it to the spend ledger.

**The briefing** (`briefing` in `knowledge.ts`, sent with `read` and
`story`) is plain text of at most about 1,000 words: what the taste model has
learned, the clearest trade-offs and asset preferences from the ledger, how often
the photographer went with or against Claude's earlier reads with examples of
each, advice they acted on, the key people, and the most recent frames kept and
rejected by hand in the open shoot. No image and no face data is part of it.

**What comes back is kept.** `read` results are stored on the frame; the words
are stored with the frame's measurements in `knowledge.json` at half weight, and
`absorb` (run whenever the app relearns) raises or lowers that weight by what the
photographer decided. The emotion and gesture Claude named become examples in
their machines. A story lesson is kept once the photographer uses the sequence.

## How a frame's value is put together

```
measurements ──► emotion machine ─┐
(faces, bodies,  gesture machine ─┤
 colour, focus)  people (key?) ───┼─► craft, moment ─► ledger: mistakes ─► taste model ─► suggestion
                 words (Claude's, │   (style weighs     against assets     (earned trust)
                 or recognised) ──┘    emotions)        (forgive / lift)
```

Each arrow back from a decision: the taste model retrains, the style's emotion
weights shift, the ledger re-files the project, Claude's descriptions of the
decided frames are re-weighted. All four are rebuilt from stored evidence per
project, so changing your mind in an old project is learned too, and
`reestimateAll` can rebuild everything from the projects on disk.

## Photo readings: how they are built, and how they grow

There is no screen for these. They are measured per frame in the background and feed
the cull and training. They answer, for one photograph, the questions a retoucher asks
before touching it. Each has a measurable part.

| Question | Built | How |
| --- | --- | --- |
| Where does the eye go? | yes | Centre-surround contrast in brightness and colour plus edge density (`attentionMap`), then faces added (`withFaces`). A flat bright area scores nothing. |
| What pulls the eye that should not? | yes | Compact high-attention regions outside the subject and a margin around it (`distractions`), judged without the face prior. |
| Does the subject separate from the background? | yes | Along the mask's outline, brightness and colour just inside against just outside (`separation`); merging stretches are located and named. |
| Does the picture read as masses? | yes | Three tonal masses (`notan`); which one the subject and its surroundings fall in. |
| Is the skin even? Is its colour right? | yes | Blotch-scale variation in brightness and redness (`skinEvenness`); CIELAB hue against the usual band, spread, face against body, lips against skin (`skinColour`). Eyes and lips are excluded. |
| Is the background fighting the subject? | yes | Edge density around the outline against the picture's average; colour families and hue spread (`readBackground`); saturation and local contrast of background against subject. |
| Where does the gaze lead? | partly | Head turn and the room in that direction. Iris-level gaze is not read yet. |
| Depth (what is near, what is far) | **no** | Needs a depth model (Depth Anything V2 small, about 25 MB, run with `onnxruntime-web`). Its download host is not reachable from the build environment used so far, so it could not be integrated and tested. Would add: a depth map, "atmospheric perspective" advice by distance, and a foreground/background split where there is no person. |
| Scene concepts (sky, vegetation, water, building, ground) | rough | Sky and vegetation are guessed from colour and position. A proper answer needs a scene-segmentation model (SegFormer-B0 on ADE20K, about 15 MB, same runtime as depth). |
| Doing the retouch (cleaning skin, removing objects, applying the masks) | **no, by design** | Sift does not change photographs; the work is done in Lightroom and Photoshop, where it stays editable. |

**To add depth and scene concepts:** add `onnxruntime-web` and its WASM files to the
renderer's public folder; a `depth.ts` and `scene.ts` beside `segment.ts`, each
returning a map at the working size; and in `findings`:
subject-to-background distance for the separation advice, and named regions
("the sky", "the foliage") in place of positions for distractions. The `Analysis`
object in `reading.ts` is where new maps are attached.

**To sharpen the masks:** run the segmenter per person on a crop (the people boxes
from `faces.ts` already exist), or replace it with a matting model; the export path
does not change.

## Tests

- `tests/*.test.ts`: unit tests of the pure logic (grouping, scoring, profiles, look,
  learner, diagnosis, emotions, gestures, people, knowledge, re-estimates, EXIF orientation).
- `tests/e2e/smoke.mjs`: drives the real app through every screen, with Claude
  replaced by a stand-in.
- CI (`.github/workflows/build.yml`): type-check, unit tests on Linux and Windows,
  build, Windows installer.
