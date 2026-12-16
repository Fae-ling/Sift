import { useState } from 'react'
import type { ExportResult, XmpItem } from '@shared/types'
import { useStore } from '../store'
import { PageHeader } from '../components/PageHeader'
import { starsFor } from '@shared/claudeTools'
import { CONFIRM_STARS } from '../analysis/outcome'

export function Export(): React.JSX.Element {
  const { project, notify, recordSent, readBackLightroom } = useStore()
  const [back, setBack] = useState<{ confirmed: number; dropped: number; rescued: number; read: number } | null>(null)
  const [includeRejects, setIncludeRejects] = useState(true)
  const [autoStars, setAutoStars] = useState(false)
  const [result, setResult] = useState<{ kind: string; r: ExportResult } | null>(null)
  const [busy, setBusy] = useState(false)
  if (!project) return <></>

  const picks = project.shots.filter((s) => s.decision === 'pick')
  const rejects = project.shots.filter((s) => s.decision === 'reject')
  const items: XmpItem[] = [
    ...picks.map((s) => ({ path: s.path, rating: s.rating || (autoStars ? starsFor(s.score?.overall ?? 0) : 0), label: 'Green' })),
    ...(includeRejects ? rejects.map((s) => ({ path: s.path, rating: 0, label: 'Red' })) : [])
  ]

  const run = async (kind: string, job: () => Promise<ExportResult | null>): Promise<void> => {
    setBusy(true)
    try {
      const r = await job()
      if (r) setResult({ kind, r })
    } catch (err) {
      notify(`Could not finish: ${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <PageHeader title="Hand off to Lightroom" lead="Your picks and rejects travel as ratings and colour labels in small sidecar files beside each RAW. The RAW files are never changed." />

      <div className="stats">
        <div className="card">
          <div className="stat" style={{ color: 'var(--pick)' }}>{picks.length}</div>
          <div className="muted small">picks → Green label, with your stars</div>
        </div>
        <div className="card">
          <div className="stat" style={{ color: 'var(--reject)' }}>{rejects.length}</div>
          <div className="muted small">rejects → Red label</div>
        </div>
      </div>

      <label style={{ fontWeight: 400 }} className="row">
        <input type="checkbox" style={{ width: 'auto' }} checked={includeRejects} onChange={(e) => setIncludeRejects(e.target.checked)} />
        Also label rejects, so you can filter them out in Lightroom
      </label>

      <label style={{ fontWeight: 400 }} className="row">
        <input type="checkbox" style={{ width: 'auto' }} checked={autoStars} onChange={(e) => setAutoStars(e.target.checked)} />
        Give picks I have not rated a starting star rating from their scores (a first sort for the edit, yours to change)
      </label>

      <div className="row" style={{ marginTop: 16 }}>
        <button className="primary" disabled={busy || items.length === 0} onClick={() =>
            void run('sidecars', async () => {
              const r = await window.studio.exportXmp(items)
              // Kept, so a later read-back can tell your Lightroom changes from what Sift wrote.
              recordSent(items, r.failed.map((f) => f.path))
              return r
            })
          }
        >
          Write ratings for {items.length} photos
        </button>
        <button
          disabled={busy || picks.length === 0}
          onClick={() =>
            void run('copies', async () => {
              const dest = await window.studio.pickFolder()
              return dest ? window.studio.copySelects(picks.map((s) => s.path), dest) : null
            })
          }
        >
          Copy the {picks.length} picks to a folder…
        </button>
      </div>

      {result && (
        <div className={`note ${result.r.failed.length ? 'warn' : 'teach'}`}>
          <p>
            {result.r.written} {result.kind} written{result.r.failed.length ? `, ${result.r.failed.length} skipped` : ''}.
          </p>
          {result.r.failed.slice(0, 5).map((f) => (
            <p className="small muted" key={f.path}>
              {f.path.split(/[\\/]/).pop()}: {f.error}
            </p>
          ))}
        </div>
      )}

      <h2>In Lightroom Classic</h2>
      <ol style={{ lineHeight: 1.7, paddingLeft: 20 }}>
        <li>
          <b>Not imported yet:</b> import the folder as usual. Ratings and labels arrive with the photos.
        </li>
        <li>
          <b>Already in the catalog:</b> select the photos, then Metadata → Read Metadata from Files.
        </li>
        <li>Filter by the Green label (or by stars) to see only your picks, and start editing.</li>
      </ol>
      <h2>After your edit</h2>
      <p className="muted">
        What you do in Lightroom says more about your taste than the first pass. In Lightroom, select the photos and choose Metadata → Save Metadata to Files (Ctrl+S); then read them back here.
        A pick you rate {CONFIRM_STARS} stars or more counts double; a pick you label Red, or a reject you rate or label Green, is learned as the correction. Frames you put in the story count double too.
      </p>
      <div className="row">
        <button
          disabled={busy || picks.length + rejects.length === 0}
          onClick={() =>
            void (async () => {
              setBusy(true)
              try {
                setBack(await readBackLightroom())
              } catch (err) {
                notify(`Could not read the sidecars: ${(err as Error).message}`)
              } finally {
                setBusy(false)
              }
            })()
          }
        >
          Learn from my Lightroom edit
        </button>
      </div>
      {back && (
        <div className="note teach">
          <p>
            {back.read === 0
              ? 'No ratings or labels found. Save the metadata to files in Lightroom first.'
              : `${back.confirmed} pick${back.confirmed === 1 ? '' : 's'} confirmed, ${back.dropped} dropped later, ${back.rescued} reject${back.rescued === 1 ? '' : 's'} rescued. Learned from.`}
          </p>
        </div>
      )}

      <div className="note">
        <p className="small muted">
          Colour labels are matched by name. If a label shows up white in Lightroom, your label set uses different
          names: choose Metadata → Color Label Set → Lightroom Default. Pick and reject flags are private to
          Lightroom's catalog and cannot be set from outside, which is why labels are used here.
        </p>
      </div>
    </div>
  )
}
