import { tagSuggestions } from '../analysis/style'
import { useStore } from '../store'
import { TagInput } from './TagInput'

/**
 * What a shoot or style is after and what works against it, as two rows of tags.
 * A wanted emotion counts as good even when it usually reads as negative (pain, sadness).
 */
export function WantAvoid({
  id,
  want,
  avoid,
  onChange,
  onTeach,
  first
}: {
  id: string
  want: string[]
  avoid: string[]
  onChange: (patch: { want?: string[]; avoid?: string[] }) => void
  /** Opens the Emotions page, to teach Sift a feeling it cannot see on faces yet. */
  onTeach: () => void
  first?: boolean
}): React.JSX.Element {
  const { emotions, learned } = useStore()
  const known = new Set(emotions.concepts.map((c) => c.name.toLowerCase()))
  const names = emotions.concepts.map((c) => c.name)
  const seen = [...want, ...avoid].filter((t) => known.has(t))
  return (
    <div className="grid-2">
      <div>
        <label htmlFor={`${id}-want`} style={first ? { marginTop: 0 } : undefined}>
          Want<span className="hint">feelings and things this is after</span>
        </label>
        <TagInput id={`${id}-want`} value={want} onChange={(w) => onChange({ want: w })} suggestions={tagSuggestions('want', names, learned.styles)} placeholder="e.g. trust, surrender, pain" />
      </div>
      <div>
        <label htmlFor={`${id}-avoid`} style={first ? { marginTop: 0 } : undefined}>
          Avoid<span className="hint">what counts against a frame</span>
        </label>
        <TagInput id={`${id}-avoid`} value={avoid} onChange={(a) => onChange({ avoid: a })} suggestions={tagSuggestions('avoid', names, learned.styles)} placeholder="e.g. posed smile" max={8} />
      </div>
      {(want.length > 0 || avoid.length > 0) && (
        <p className="field-help" style={{ gridColumn: '1 / -1', marginTop: 0 }}>
          {seen.length ? `Sift reads ${seen.join(', ')} on faces itself; ` : ''}Claude's reads weigh every tag, and a wanted one counts as good even when it looks like pain or sadness.{' '}
          <button className="link" onClick={onTeach}>
            Teach Sift a new emotion
          </button>
        </p>
      )}
    </div>
  )
}
