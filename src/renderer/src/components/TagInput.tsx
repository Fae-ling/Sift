import { useState } from 'react'

/**
 * Tags as chips: tap a suggestion or type one and press Enter (or a comma).
 * Typing narrows the suggestions; Backspace in an empty box takes the last tag off.
 */
export function TagInput({
  id,
  value,
  onChange,
  suggestions = [],
  placeholder,
  lower = true,
  max = 12
}: {
  id: string
  value: string[]
  onChange: (tags: string[]) => void
  suggestions?: string[]
  placeholder?: string
  /** Store tags in lower case. Off for longer phrases such as "Online gallery". */
  lower?: boolean
  /** How many suggestions to show at once. */
  max?: number
}): React.JSX.Element {
  const [text, setText] = useState('')
  const norm = (t: string): string => (lower ? t.trim().toLowerCase() : t.trim())
  const has = new Set(value.map((v) => v.toLowerCase()))
  const add = (raw: string): void => {
    const parts = raw.split(',').map(norm).filter((t) => t && !has.has(t.toLowerCase()))
    if (parts.length) onChange([...value, ...new Set(parts)])
    setText('')
  }
  const remove = (t: string): void => onChange(value.filter((v) => v !== t))
  const q = text.trim().toLowerCase()
  const offered = [...new Set(suggestions)].filter((s) => !has.has(s.toLowerCase()) && (!q || s.toLowerCase().includes(q))).slice(0, max)

  return (
    <div className="tag-input">
      <div className="tag-box" onClick={() => document.getElementById(id)?.focus()}>
        {value.map((t) => (
          <span key={t} className="chip">
            {t}
            <button className="chip-x" aria-label={`Remove ${t}`} onClick={() => remove(t)}>
              ×
            </button>
          </span>
        ))}
        <input
          id={id}
          value={text}
          placeholder={value.length ? '' : placeholder}
          onChange={(e) => (e.target.value.includes(',') ? add(e.target.value) : setText(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && text.trim()) {
              e.preventDefault()
              add(text)
            } else if (e.key === 'Backspace' && !text && value.length) remove(value[value.length - 1])
          }}
          onBlur={() => text.trim() && add(text)}
        />
      </div>
      {offered.length > 0 && (
        <div className="tag-offers" aria-label="Suggestions">
          {offered.map((s) => (
            <button key={s} className="chip tag-offer" onMouseDown={(e) => e.preventDefault()} onClick={() => add(s)}>
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
