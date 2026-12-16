import { useEffect } from 'react'
import { STORY_PLANS } from '@shared/storyPlans'
import type { Beat, Brief as BriefType } from '@shared/types'
import { useStore } from '../store'
import { PageHeader } from '../components/PageHeader'
import { TagInput } from '../components/TagInput'
import { WantAvoid } from '../components/WantAvoid'
import { shootTags } from '../analysis/style'

const FIELDS: { key: keyof BriefType; label: string; hint: string; long?: boolean; placeholder: string }[] = [
  { key: 'client', label: 'Client', hint: 'who it is for', placeholder: 'Name, brand or publication' },
  { key: 'deadline', label: 'Delivery date', hint: '', placeholder: 'e.g. 14 December' },
  { key: 'clientAsk', label: 'What the client asked for', hint: 'in their words', long: true, placeholder: 'Bright, natural, lots of candid moments with family. Nothing too posed.' },
  { key: 'intention', label: 'What you want the work to say', hint: 'your own aim', long: true, placeholder: 'Quiet intimacy. I want it to feel like remembering, not like documentation.' },
  { key: 'references', label: 'Colour and visual references', hint: 'films, photographers, palettes', long: true, placeholder: 'Muted greens and warm skin like Portra 400; the window light in "Carol".' }
]

const DELIVERABLES = ['Online gallery', 'Album', 'Prints', 'Social crops', 'Vertical crops', 'Slideshow', 'Web images', 'Press selection']

/** One field of the brief, by key. A placeholder can be given to show what the style already says. */
function Field({ k, first, placeholder }: { k: keyof BriefType; first?: boolean; placeholder?: string }): React.JSX.Element {
  const { project, update } = useStore()
  const f = FIELDS.find((x) => x.key === k)!
  if (!project) return <></>
  const set = (value: string): void => update((p) => ({ ...p, brief: { ...p.brief, [k]: value } }))
  const value = String(project.brief[k] ?? '')
  return (
    <div>
      <label htmlFor={k} style={first ? { marginTop: 0 } : undefined}>
        {f.label}
        {f.hint && <span className="hint">{f.hint}</span>}
      </label>
      {f.long ? (
        <textarea id={k} rows={2} value={value} placeholder={placeholder ?? f.placeholder} onChange={(e) => set(e.target.value)} />
      ) : (
        <input id={k} list={k === 'client' ? 'past-clients' : undefined} value={value} placeholder={placeholder ?? f.placeholder} onChange={(e) => set(e.target.value)} />
      )}
    </div>
  )
}

/** The optional fields, for counting how many are filled in. */
const DETAIL_KEYS: (keyof BriefType)[] = ['client', 'deadline', 'deliverables', 'clientAsk', 'intention', 'references', 'targetCount']

export function Brief(): React.JSX.Element {
  const { project, update, setView, learned, chooseStyle, notifyUndo, summaries, refreshProjects, setBrief } = useStore()
  useEffect(() => {
    if (summaries.length === 0) void refreshProjects()
  }, [])
  if (!project) return <></>
  const set = (patch: Partial<BriefType>): void => update((p) => ({ ...p, brief: { ...p.brief, ...patch } }))
  const setPlan = (storyPlan: Beat[]): void => update((p) => ({ ...p, storyPlan }))
  const style = learned.styles.find((x) => x.id === project.styleIds[0])
  const past = summaries.filter((x) => x.id !== project.id).slice(0, 30)
  const filled = DETAIL_KEYS.filter((k) => !!project.brief[k]).length
  const musts = project.storyPlan.filter((b) => b.must).length
  const tags = shootTags(project.brief, style)
  const ownTags = project.brief.want !== undefined || project.brief.avoid !== undefined
  const clients = [...new Set(summaries.map((x) => x.client.trim()).filter(Boolean))]
  const deliverables = project.brief.deliverables.split(',').map((t) => t.trim()).filter(Boolean)

  // Copies the brief and style of an earlier shoot; the delivery date stays, since it is this shoot's own.
  const copyFrom = async (id: string): Promise<void> => {
    const other = await window.studio.projects.load(id)
    if (!other) return
    const was = { brief: project.brief, styleIds: project.styleIds, genre: project.genre, balance: project.balance, storyPlan: project.storyPlan }
    const otherStyle = other.styleIds[0]
    if (otherStyle && learned.styles.some((x) => x.id === otherStyle)) chooseStyle(otherStyle)
    update((p) => ({ ...p, brief: { ...other.brief, deadline: p.brief.deadline }, ...(otherStyle ? {} : { storyPlan: other.storyPlan }) }))
    notifyUndo(`Copied the brief from “${other.name}”.`, () => update((p) => ({ ...p, ...was })))
  }

  return (
    <div className="page">
      <PageHeader title="Brief" lead="The style and one line about the shoot are enough to start. Everything else is optional." />
      <section className="card form-section">
        <div className="grid-2">
          <div>
            <label htmlFor="style" style={{ marginTop: 0 }}>Shoot style</label>
            <select id="style" value={project.styleIds[0] ?? ''} onChange={(e) => chooseStyle(e.target.value || null)}>
              <option value="">No style</option>
              {learned.styles.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <p className="field-help">
              Sets the chapters, the mood and what the cull looks for.{' '}
              <button className="link" onClick={() => void window.studio.openWorkshop('profiles')}>
                Edit styles
              </button>
            </p>
          </div>
          {past.length > 0 && (
            <div>
              <label htmlFor="copy" style={{ marginTop: 0 }}>
                Same as a past shoot<span className="hint">optional</span>
              </label>
              <select id="copy" value="" onChange={(e) => e.target.value && void copyFrom(e.target.value)}>
                <option value="">Choose a shoot to copy…</option>
                {past.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.client ? `${x.name} · ${x.client}` : x.name}
                  </option>
                ))}
              </select>
              <p className="field-help">Copies its style, client, deliverables and wording. The delivery date stays.</p>
            </div>
          )}
        </div>
        <label htmlFor="summary">
          What is this shoot?<span className="hint">one line</span>
        </label>
        <input id="summary" value={project.brief.summary ?? ''} placeholder="e.g. Novák wedding, 40 finals, warm and candid" onChange={(e) => set({ summary: e.target.value })} />
        <WantAvoid id="brief" want={tags.want} avoid={tags.avoid} onChange={setBrief} onTeach={() => setView('emotions')} />
        <p className="field-help">
          {ownTags ? 'These tags are for this shoot only. ' : style ? `From the style ${style.name}; a change here is for this shoot only. ` : ''}
          {ownTags && (
            <button className="link" onClick={() => setBrief({ want: undefined, avoid: undefined })}>
              {style ? "Use the style's tags again" : 'Clear'}
            </button>
          )}
        </p>
      </section>

      <details className="card form-section">
        <summary>
          <b>More detail</b>
          <span className="faint small"> · optional{filled ? `, ${filled} filled in` : ''}</span>
        </summary>
        <div className="grid-2">
          <Field k="client" />
          <Field k="deadline" />
          <div>
            <label htmlFor="target">
              Final images<span className="hint">0 if undecided</span>
            </label>
            <input id="target" type="number" min={0} value={project.brief.targetCount} onChange={(e) => set({ targetCount: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
          </div>
          <div>
            <label htmlFor="deliverables">
              Deliverables<span className="hint">what gets handed over</span>
            </label>
            <TagInput id="deliverables" lower={false} value={deliverables} onChange={(d) => set({ deliverables: d.join(', ') })} suggestions={DELIVERABLES} placeholder="Tap or type, e.g. 30x30 album" max={8} />
          </div>
        </div>
        <datalist id="past-clients">
          {clients.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <p className="field-help">Keep the client's ask and your own aim apart: where they differ is where the interesting choices are.</p>
        <Field k="clientAsk" />
        <Field k="intention" placeholder={style?.feeling ? `From the style: ${style.feeling}` : undefined} />
        <Field k="references" />
      </details>

      <details className="card form-section">
        <summary>
          <b>Chapters</b>
          <span className="faint small">
            {' '}· {project.storyPlan.length} {style ? `from ${style.name}` : 'planned'}
            {musts ? `, ${musts} not to be missed` : ''}
          </span>
        </summary>
        <div className="section-head">
          <span />
          <button className="link small" onClick={() => setPlan(STORY_PLANS[project.genre])}>
            Reset to the style's plan
          </button>
        </div>
        <p className="field-help" style={{ marginTop: 0 }}>The chapters this shoot should contain. Tick the ones you must not come back without: the cull protects their frames.</p>
        <div className="plan-row with-must faint small" style={{ marginBottom: 4 }}>
          <span>Must</span>
          <span>Chapter</span>
          <span>What makes a keeper</span>
          <span />
        </div>
        {project.storyPlan.map((beat, i) => (
          <div className="plan-row with-must" key={i}>
            <span className="must">
              <input type="checkbox" checked={!!beat.must} aria-label={`${beat.name} must not be missed`} onChange={(e) => setPlan(project.storyPlan.map((b, j) => (j === i ? { ...b, must: e.target.checked } : b)))} />
            </span>
            <input value={beat.name} aria-label={`Chapter ${i + 1} name`} onChange={(e) => setPlan(project.storyPlan.map((b, j) => (j === i ? { ...b, name: e.target.value } : b)))} />
            <textarea value={beat.look} aria-label={`What to look for in ${beat.name}`} rows={2} onChange={(e) => setPlan(project.storyPlan.map((b, j) => (j === i ? { ...b, look: e.target.value } : b)))} />
            <button className="ghost remove" onClick={() => {
                const was = project.storyPlan
                setPlan(was.filter((_, j) => j !== i))
                notifyUndo(`Removed the chapter “${beat.name}”.`, () => setPlan(was))
              }} aria-label={`Remove ${beat.name}`} title="Remove chapter">
              ×
            </button>
          </div>
        ))}
        <button onClick={() => setPlan([...project.storyPlan, { name: 'New chapter', look: '' }])}>Add a chapter</button>
      </details>

      <div className="row" style={{ marginTop: 24 }}>
        <button className="primary" onClick={() => setView(project.shots.length ? 'cull' : 'import')}>
          {project.shots.length ? 'Continue culling' : 'Next: import the shoot'}
        </button>
      </div>
    </div>
  )
}
