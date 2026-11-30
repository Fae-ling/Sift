import { useEffect, useMemo, useState } from 'react'
import type { ColourMatch, DevelopInfo, ExportResult, MatchRun, Shot } from '@shared/types'
import { jobsFor, planMatch, type FrameMatch, type SceneJobs } from '../analysis/match'
import { thumbUrl } from '../analysis/pipeline'
import { Menu } from '../components/Menu'
import { PageHeader } from '../components/PageHeader'
import { useStore } from '../store'

const EMPTY: ColourMatch = { anchors: {}, master: null, runs: [] }
const clock = (ms: number): string => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const stops = (v: number): string => `${v > 0 ? '+' : ''}${v.toFixed(2)}`

const SOURCE: Record<SceneJobs['source']['kind'], string> = {
  anchor: 'Your edit of the anchor goes to the whole scene, white balance included.',
  master: 'The master look goes to the scene, with white balance left as shot (the light here is not the master’s).',
  exposure: 'No edit to copy yet: only brightness is evened out. Edit the anchor in Lightroom to carry your look too.'
}

/**
 * Series colour matching. The photographer edits one frame per scene (or one
 * master frame) in Lightroom and saves its metadata to file; Sift copies that
 * edit to the scene's other picks through their sidecars and evens out the
 * brightness frame by frame. One scene first, as a sample, then the rest.
 */
export function Match(): React.JSX.Element {
  const { project, update, notify } = useStore()
  const [develop, setDevelop] = useState<Map<string, DevelopInfo> | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ what: string; r: ExportResult } | null>(null)
  const [sampleScene, setSampleScene] = useState<number | null>(null)

  const cm = project?.colourMatch ?? EMPTY
  const picks = useMemo(() => (project?.shots ?? []).filter((s) => s.decision === 'pick' && s.analysis), [project?.shots])
  const byId = useMemo(() => new Map(picks.map((s) => [s.id, s])), [picks])
  const plans = useMemo(() => planMatch(picks, cm.anchors), [picks, cm.anchors])
  const live = cm.runs.filter((r) => !r.undone)
  const ours = useMemo(() => new Set(live.flatMap((r) => r.paths)), [live])
  const scenes = useMemo(() => (develop ? plans.map((p) => jobsFor(p, byId, develop, cm.master, ours)) : []), [plans, byId, develop, cm.master, ours])
  const sampled = live.length > 0

  const readEdits = async (): Promise<void> => {
    if (!picks.length) return
    setBusy(true)
    try {
      const info = await window.studio.develop.read(picks.map((s) => s.path))
      setDevelop(new Map(info.map((d) => [d.path, d])))
    } catch (err) {
      notify(`Could not read the sidecars: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void readEdits()
    // Read once when the screen opens; the button reads again after editing in Lightroom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id])

  if (!project) return <></>

  const setMatch = (fn: (c: ColourMatch) => ColourMatch): void => update((p) => ({ ...p, colourMatch: fn(p.colourMatch ?? EMPTY) }))
  const writable = scenes.filter((s) => s.jobs.length > 0)
  const sample = writable.find((s) => s.sceneId === sampleScene) ?? writable.find((s) => s.source.kind !== 'exposure') ?? writable[0]
  const rest = writable.filter((s) => !live.some((r) => r.sceneIds.includes(s.sceneId)))

  const run = async (chosen: SceneJobs[], isSample: boolean): Promise<void> => {
    const jobs = chosen.flatMap((s) => s.jobs)
    if (!jobs.length) return
    setBusy(true)
    try {
      const id = `m${Date.now().toString(36)}`
      const r = await window.studio.develop.apply(project.id, id, jobs)
      const failed = new Set(r.failed.map((f) => f.path))
      const record: MatchRun = { id, at: Date.now(), sceneIds: chosen.map((s) => s.sceneId), paths: jobs.map((j) => j.path).filter((p) => !failed.has(p)), sample: isSample }
      setMatch((c) => ({ ...c, runs: [...c.runs, record] }))
      setResult({ what: isSample ? 'sample' : 'match', r })
      await readEdits()
    } catch (err) {
      notify(`Could not finish: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const undo = async (r: MatchRun): Promise<void> => {
    setBusy(true)
    try {
      const out = await window.studio.develop.undo(project.id, r.id)
      setMatch((c) => ({ ...c, runs: c.runs.map((x) => (x.id === r.id ? { ...x, undone: true } : x)) }))
      setResult({ what: 'undo', r: out })
      await readEdits()
    } catch (err) {
      notify(`Could not undo: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const edited = picks.filter((s) => develop?.get(s.path)?.edited && !ours.has(s.path))
  const masterOptions = [{ id: '', label: 'No master look', hint: 'Scenes whose anchor you have not edited only get their brightness evened out' }, ...edited.map((s) => ({ id: s.path, label: s.name, hint: `Scene ${s.sceneId ?? 0}` }))]

  return (
    <div className="page">
      <PageHeader
        title="Match colour"
        lead="Make each scene look like one series. Edit one frame per scene in Lightroom; Sift gives the scene's other picks the same settings and evens out their brightness. Only the small sidecar files beside your RAWs are written, each backed up first."
      />

      <h2>1. Edit the anchors in Lightroom</h2>
      <ol style={{ lineHeight: 1.7, paddingLeft: 20 }}>
        <li>Each scene below has an <b>anchor</b>: its most typical pick (click another frame to change it). Edit it in Lightroom Classic: white balance, tone, your look or a preset from the Look extractor.</li>
        <li>With the anchors selected, choose Metadata → Save Metadata to File (Ctrl+S), so the edit reaches the sidecar.</li>
        <li>
          Come back and{' '}
          <button disabled={busy} onClick={() => void readEdits()}>
            Read my edits again
          </button>
        </li>
      </ol>
      <div className="row">
        <span className="muted small">Master look for scenes without an edited anchor:</span>
        <Menu label="Master look" placeholder="No master look" value={cm.master ?? ''} options={masterOptions} onChange={(id) => setMatch((c) => ({ ...c, master: id || null }))} />
      </div>

      {develop && (
        <>
          <h2>2. {sampled ? 'Match the rest' : 'Try one scene first'}</h2>
          {!sampled ? (
            <div className="note teach">
              <p>
                Sift writes one scene first, so you can check it in Lightroom before anything else changes. Choose a scene with the radio button, then
                write it.
              </p>
              <button className="primary" disabled={busy || !sample} onClick={() => sample && void run([sample], true)}>
                {sample ? `Match scene ${sample.sceneId} (${sample.jobs.length} photos)` : 'Nothing to match yet'}
              </button>
            </div>
          ) : (
            <div className="note teach">
              <p>In Lightroom, select the sample's photos and choose Metadata → Read Metadata from Files. If the scene looks like one series, match the rest; if not, undo the sample below.</p>
              <button className="primary" disabled={busy || !rest.length} onClick={() => void run(rest, false)}>
                {rest.length ? `Match the other ${rest.length} scenes (${rest.reduce((n, s) => n + s.jobs.length, 0)} photos)` : 'Every scene is matched'}
              </button>
            </div>
          )}

          {result && (
            <div className={`note ${result.r.failed.length ? 'warn' : 'teach'}`}>
              <p>
                {result.what === 'undo' ? 'Put back' : 'Wrote'} {result.r.written} sidecars{result.r.failed.length ? `; ${result.r.failed.length} could not be ${result.what === 'undo' ? 'put back' : 'written'}` : ''}.
                {result.what !== 'undo' && ' In Lightroom: select them, then Metadata → Read Metadata from Files.'}
              </p>
              {result.r.failed.slice(0, 5).map((f) => (
                <p className="small muted" key={f.path}>
                  {f.path.split(/[\\/]/).pop()}: {f.error}
                </p>
              ))}
            </div>
          )}

          {scenes.map((s) => (
            <Scene
              key={s.sceneId}
              projectId={project.id}
              scene={s}
              anchor={byId.get(plans.find((p) => p.sceneId === s.sceneId)!.anchorId)!}
              frames={plans.find((p) => p.sceneId === s.sceneId)!.frames}
              byId={byId}
              done={live.some((r) => r.sceneIds.includes(s.sceneId))}
              chosen={!sampled && sample?.sceneId === s.sceneId}
              onChoose={!sampled && s.jobs.length ? () => setSampleScene(s.sceneId) : undefined}
              onAnchor={(id) => setMatch((c) => ({ ...c, anchors: { ...c.anchors, [s.sceneId]: id } }))}
            />
          ))}
          {!scenes.length && <p className="muted">No picks yet. Pick your keepers in Cull first.</p>}
        </>
      )}

      {cm.runs.length > 0 && (
        <>
          <h2>Runs</h2>
          {[...cm.runs].reverse().map((r) => (
            <div className="row" key={r.id} style={{ marginBottom: 6 }}>
              <span className={r.undone ? 'muted' : ''}>
                {new Date(r.at).toLocaleString()} · {r.sample ? 'sample, ' : ''}scene{r.sceneIds.length > 1 ? 's' : ''} {r.sceneIds.join(', ')} · {r.paths.length} sidecars{r.undone ? ' · undone' : ''}
              </span>
              {!r.undone && (
                <button disabled={busy} onClick={() => void undo(r)}>
                  Undo
                </button>
              )}
            </div>
          ))}
        </>
      )}

      <div className="note">
        <p className="small muted">
          Picks you have already edited in Lightroom are never overwritten. Crops, masks, healing and geometry stay with their own photo and are never
          copied. Reading metadata from files replaces what Lightroom's catalogue holds for those photos, which for unedited picks is only the import
          defaults. Brightness is measured on the camera's preview, so corrections are gentle, capped at 1.5 stops, and left out where the light seems to
          have changed (marked ⚠).
        </p>
      </div>
    </div>
  )
}

function Scene(props: {
  projectId: string
  scene: SceneJobs
  anchor: Shot
  frames: FrameMatch[]
  byId: Map<string, Shot>
  done: boolean
  chosen: boolean
  onChoose?: () => void
  onAnchor: (shotId: string) => void
}): React.JSX.Element {
  const { scene, anchor, frames, byId } = props
  const written = new Map(scene.jobs.map((j) => [j.path, j]))
  const own = new Set(scene.ownEdits)
  const flagged = frames.filter((f) => f.flag).length
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <label className="row" style={{ fontWeight: 600 }}>
          {props.onChoose && <input type="radio" style={{ width: 'auto' }} checked={props.chosen} onChange={props.onChoose} aria-label={`Use scene ${scene.sceneId} as the sample`} />}
          Scene {scene.sceneId} · {clock(anchor.time)} · {frames.length + 1} picks
        </label>
        <span className="small muted">
          {props.done ? 'matched' : `${scene.jobs.length} to write`}
          {flagged ? ` · ${flagged} ⚠` : ''}
          {own.size ? ` · ${own.size} edited by you, left alone` : ''}
        </span>
      </div>
      <p className="small muted">{SOURCE[scene.source.kind]}</p>
      <div className="row" style={{ gap: 6 }}>
        <div className="thumb sel" title={`${anchor.name}: the anchor`}>
          <img src={thumbUrl(props.projectId, anchor.id)} alt={`${anchor.name}, anchor`} />
          <span className="stars">anchor</span>
        </div>
        {frames.map((f) => {
          const s = byId.get(f.shotId)!
          const job = written.get(s.path)
          const title = [s.name, own.has(s.id) ? 'Already edited by you: left alone.' : f.reason, f.flag ? `⚠ ${f.flag}` : '', 'Click to make it the anchor.'].filter(Boolean).join('\n')
          return (
            <div key={f.shotId} className={`thumb ${own.has(s.id) ? 'reject' : ''}`} title={title} onClick={() => props.onAnchor(s.id)} role="button" aria-label={title}>
              <img src={thumbUrl(props.projectId, s.id)} alt="" />
              {f.flag && <span className="w">⚠</span>}
              {f.exposure !== 0 && !own.has(s.id) && <span className="stars">{stops(f.exposure)} EV</span>}
              {!job && !own.has(s.id) && f.exposure === 0 && scene.source.kind === 'exposure' && <span className="stars">as is</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
