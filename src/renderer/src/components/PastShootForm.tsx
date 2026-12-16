import { useState } from 'react'
import { useStore, type PastFound, type PastResult } from '../store'

const baseName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path
const frames = (n: number): string => `${n} frame${n === 1 ? '' : 's'}`

type Stage = { step: 'form' } | { step: 'checking' } | { step: 'reading'; found: PastFound } | { step: 'done'; result: PastResult; name: string }

/**
 * Teaches the cull from a shoot culled before Sift: imports its folder as a
 * project, takes the decisions from Lightroom ratings or from the files that
 * were delivered, and learns from them as unprompted choices.
 */
export function PastShootForm({ onDone, compact }: { onDone?: (count: number) => void; compact?: boolean }): React.JSX.Element {
  const { learned, ingest, learnFromPastShoot, cancelIngest } = useStore()
  const [folder, setFolder] = useState<string | null>(null)
  const [styleId, setStyleId] = useState(learned.styles[0]?.id ?? '')
  const [how, setHow] = useState<'ratings' | 'delivered'>('ratings')
  const [stars, setStars] = useState(1)
  const [delivered, setDelivered] = useState<string | null>(null)
  const [fast, setFast] = useState(true)
  const [stage, setStage] = useState<Stage>({ step: 'form' })
  const [error, setError] = useState<string | null>(null)

  const start = async (): Promise<void> => {
    if (!folder) return
    setError(null)
    setStage({ step: 'checking' })
    try {
      const result = await learnFromPastShoot({
        folder,
        name: `Past shoot: ${baseName(folder)}`,
        styleId,
        from: how === 'ratings' ? { stars } : { delivered: delivered! },
        fast,
        onFound: (found) => setStage({ step: 'reading', found })
      })
      setStage({ step: 'done', result, name: baseName(folder) })
      setFolder(null)
      setDelivered(null)
      onDone?.(result.kept + result.notKept)
    } catch (err) {
      setError((err as Error).message)
      setStage({ step: 'form' })
    }
  }

  if (stage.step === 'checking') {
    return (
      <div className="past-progress">
        <p className="small">Looking for your {how === 'ratings' ? 'stars' : 'delivered files'} in “{baseName(folder ?? '')}”…</p>
        <div className="bar indeterminate">
          <div />
        </div>
      </div>
    )
  }

  if (stage.step === 'reading') {
    const { found } = stage
    const left = ingest.total - ingest.done
    const perFrame = ingest.done ? (Date.now() - ingest.startedAt) / ingest.done : 0
    const done = found.readBefore + ingest.done
    return (
      <div className="past-progress">
        <p className="small">
          Found {frames(found.frames)}: <strong>{found.kept} kept</strong>, {found.notKept} not kept.
          {found.readBefore > 0 && ` Carrying on from the ${found.readBefore} read last time.`}
        </p>
        <p className="small">
          {ingest.running
            ? `Reading ${done} of ${found.frames}${perFrame ? `, about ${Math.max(1, Math.round((left * perFrame) / 60000))} min left` : ''}…`
            : 'Learning from your choices…'}
        </p>
        <div className="bar">
          <div style={{ width: `${(100 * done) / Math.max(1, found.frames)}%` }} />
        </div>
        <p className="faint small" style={{ marginTop: 8 }}>
          Stay on this screen until it finishes: opening a shoot stops the reading. You can use other programs meanwhile.
        </p>
        {ingest.running && (
          <button style={{ marginTop: 8 }} onClick={cancelIngest}>
            Stop and learn from what is read
          </button>
        )}
      </div>
    )
  }

  if (stage.step === 'done') {
    const { result } = stage
    const learnt = result.kept + result.notKept
    return (
      <div className="past-progress">
        <p className="small">
          {learnt
            ? `Learned from ${frames(learnt)} of “${stage.name}”: ${result.kept} kept, ${result.notKept} not kept.`
            : `“${stage.name}” had already been learned from, so there was nothing new.`}
          {result.read < result.frames && ` ${result.frames - result.read} frames were not read yet; choose the same folder again to add them.`}
        </p>
        <button style={{ marginTop: 8 }} onClick={() => setStage({ step: 'form' })}>
          Learn from another shoot
        </button>
      </div>
    )
  }

  return (
    <div className={`past-form ${compact ? 'compact' : ''}`}>
      <p className="small" style={{ marginTop: 0 }}>
        You need the folder of original RAW or JPEG files and, {how === 'ratings' ? 'saved to those files, the stars you gave in Lightroom' : 'in a second folder, the files you delivered'}. Sift checks
        this first and tells you what it found before the long part starts.
      </p>
      <div className="field-row">
        <span className="field-label">The shoot</span>
        <button title={folder ?? undefined} onClick={() => void window.studio.pickFolder().then((f) => f && (setFolder(f), setError(null)))}>
          {folder ? baseName(folder) : 'Choose its folder of originals…'}
        </button>
      </div>
      <div className="field-row">
        <span className="field-label">Kind of shoot</span>
        <select value={styleId} onChange={(e) => setStyleId(e.target.value)} aria-label="Kind of shoot" style={{ maxWidth: 260 }}>
          {learned.styles.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field-row">
        <span className="field-label">What you kept</span>
        <div className="segmented" role="group" aria-label="Where your choices are">
          <button className={how === 'ratings' ? 'on' : ''} onClick={() => setHow('ratings')}>
            Lightroom stars
          </button>
          <button className={how === 'delivered' ? 'on' : ''} onClick={() => setHow('delivered')}>
            Delivered files
          </button>
        </div>
      </div>
      {how === 'ratings' ? (
        <div className="field-row">
          <span className="field-label" />
          <label className="row small" style={{ margin: 0, fontWeight: 400 }}>
            kept means at least
            <select style={{ width: 76 }} value={stars} onChange={(e) => setStars(Number(e.target.value))} aria-label="Minimum stars for a kept frame">
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} ★
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <div className="field-row">
          <span className="field-label" />
          <button title={delivered ?? undefined} onClick={() => void window.studio.pickFolder().then((f) => f && (setDelivered(f), setError(null)))}>
            {delivered ? baseName(delivered) : 'Choose the folder of delivered files…'}
          </button>
        </div>
      )}
      <div className="field-row">
        <span className="field-label" />
        <label className="row small" style={{ margin: 0, fontWeight: 400 }}>
          <input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} />
          Quick read (about twice as fast; does not tell people apart)
        </label>
      </div>
      <p className="faint small">
        {how === 'ratings'
          ? 'Stars must be in the files: in Lightroom Classic, select all, then Metadata → Save Metadata to Files (Ctrl+S). Frames without stars count as not kept.'
          : 'Exported files are matched to originals by name, so IMG_0123-Edit.jpg counts for IMG_0123.ARW.'}
      </p>
      {error && (
        <p className="small form-error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={!folder || !styleId || (how === 'delivered' && !delivered)} onClick={() => void start()}>
        Learn from this shoot
      </button>
    </div>
  )
}
