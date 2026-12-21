// Pop-up for correcting one book's Sommelier tags. Pick from the same fixed
// tag list the AI uses; your version then replaces the AI's for this book.

import { useEffect, useState } from 'react'
import { T } from '../lib/theme'
import { TAG_VOCABULARY, SPICE_LABELS } from '../lib/tagVocabulary'
import { saveMyTags, tagDraft } from '../lib/bookTags'

const SECTIONS = [
  { key: 'genre', label: 'Genre' },
  { key: 'trope', label: 'Tropes' },
  { key: 'mood', label: 'Mood', note: 'How does it make you feel?' },
  { key: 'experience', label: 'Reading experience', note: 'What does reading it feel like?' },
  { key: 'atmosphere', label: 'Atmosphere', note: 'What world or vibe are you stepping into?' },
  { key: 'season', label: 'Season' },
  { key: 'content_warning', label: 'Trigger warnings', note: 'Shown on the book as a heads-up. Never used to hide it.' },
  { key: 'narration', label: 'Audiobook narration', note: 'Dual = narrators take turns by chapter · Duet = both voice their characters in the same scenes.' },
]

const pill = selected => ({
  padding: '6px 11px', borderRadius: '999px', fontSize: '12px', cursor: 'pointer', fontFamily: 'inherit',
  border: `1px solid ${selected ? T.gold : T.goldBorder}`,
  background: selected ? T.gold : 'transparent',
  color: selected ? '#28121f' : T.subtle,
  fontWeight: selected ? 600 : 400,
})

const button = { padding: '10px 16px', borderRadius: '9px', border: `1px solid ${T.goldBorder}`, background: T.surface, color: T.goldLight, cursor: 'pointer', fontSize: '13px', fontFamily: 'inherit' }

// The spice + tag pills on their own, for the add-a-book forms.
export function TagPicker({ draft, setDraft }) {
  function toggle(key, value) {
    setDraft(current => ({
      ...current,
      [key]: current[key].includes(value) ? current[key].filter(item => item !== value) : [...current[key], value],
    }))
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <section>
        <h3 style={{ color: T.goldLight, fontSize: '13px', margin: '0 0 8px' }}>Spice</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {[0, 1, 2, 3, 4, 5].map(level => (
            <button key={level} type="button" aria-pressed={draft.spice_level === level}
              onClick={() => setDraft(current => ({ ...current, spice_level: level }))} style={pill(draft.spice_level === level)}>
              {level === 0 ? '' : `${'🌶️'.repeat(level)} `}{SPICE_LABELS[level]}
            </button>
          ))}
          <button type="button" aria-pressed={draft.spice_level == null}
            onClick={() => setDraft(current => ({ ...current, spice_level: null }))} style={pill(draft.spice_level == null)}>
            Not sure
          </button>
        </div>
      </section>
      {SECTIONS.map(({ key, label, note }) => {
        const options = [...TAG_VOCABULARY[key], ...draft[key].filter(value => !TAG_VOCABULARY[key].includes(value))]
        return (
          <section key={key}>
            <h3 style={{ color: key === 'content_warning' ? '#f0c27a' : T.goldLight, fontSize: '13px', margin: '0 0 4px' }}>
              {label} <span style={{ color: T.muted, fontWeight: 400 }}>({draft[key].length})</span>
            </h3>
            {note && <p style={{ color: T.muted, fontSize: '12px', margin: '0 0 8px' }}>{note}</p>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: note ? 0 : '8px' }}>
              {options.map(value => (
                <button key={value} type="button" aria-pressed={draft[key].includes(value)}
                  onClick={() => toggle(key, value)} style={pill(draft[key].includes(value))}>
                  {value}
                </button>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

export default function TagEditor({ work, tags, onClose, onSaved }) {
  const [draft, setDraft] = useState(() => tagDraft(tags))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape' && !saving) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, saving])

  async function save(payload) {
    setSaving(true)
    setError('')
    try {
      await saveMyTags(work.id, payload)
      await onSaved(payload.reset ? null : draft)
    } catch (err) {
      setError(err?.message || 'Saving failed.')
      setSaving(false)
    }
  }

  return (
    <div
      role="dialog" aria-modal="true" aria-label={`Edit tags for ${work.title}`}
      onClick={event => { if (event.target === event.currentTarget && !saving) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 150, background: 'rgba(10,5,9,0.72)', display: 'grid', placeItems: 'center', padding: '16px' }}
    >
      <div style={{
        background: T.bg, border: `1px solid ${T.goldBorder}`, borderRadius: '16px', width: '100%', maxWidth: '640px',
        maxHeight: '88vh', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 50px rgba(0,0,0,0.45)',
      }}>
        <div style={{ padding: '20px 22px 12px', borderBottom: `1px solid ${T.goldBorder}` }}>
          <div style={{ color: T.gold, fontSize: '11px', letterSpacing: '0.12em', textTransform: 'uppercase' }}>Edit tags</div>
          <h2 style={{ fontFamily: 'var(--heading)', color: T.white, margin: '4px 0 0', fontSize: '21px' }}>{work.title}</h2>
          {work.primary_author && <div style={{ color: T.muted, fontSize: '13px', marginTop: '2px' }}>{work.primary_author}</div>}
          {tags?.unsure && !tags?.edited && (
            <p style={{ color: '#f0c27a', fontSize: '12px', margin: '10px 0 0' }}>
              The AI didn't recognise this book, so these tags are a guess from its description. Your version will replace them.
            </p>
          )}
        </div>

        <div style={{ padding: '16px 22px', overflowY: 'auto' }}>
          <TagPicker draft={draft} setDraft={setDraft} />
        </div>

        <div style={{ padding: '14px 22px', borderTop: `1px solid ${T.goldBorder}`, display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
          {error && <div role="alert" style={{ color: '#f3b3b9', fontSize: '13px', width: '100%' }}>{error}</div>}
          {tags?.edited && (
            <button type="button" disabled={saving} onClick={() => save({ reset: true })} style={{ ...button, color: T.muted }}>
              Go back to the AI's tags
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button type="button" disabled={saving} onClick={onClose} style={{ ...button, color: T.muted }}>Cancel</button>
          <button type="button" disabled={saving} onClick={() => save({ tags: draft })}
            style={{ ...button, background: T.gold, color: '#28121f', border: 'none', fontWeight: 700 }}>
            {saving ? 'Saving…' : 'Save my tags'}
          </button>
        </div>
      </div>
    </div>
  )
}
