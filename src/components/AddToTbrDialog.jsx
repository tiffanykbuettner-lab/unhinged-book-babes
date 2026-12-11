// Pop-up for adding one book to your TBR: owned or not, format, reading status.
// Owned books are also added to your Library. Used by search results,
// "Add it by hand" and books saved from search earlier.

import { useEffect, useState } from 'react'
import { addToTbr } from '../lib/addToTbr'
import { T } from '../lib/theme'
import OptionalTags from './OptionalTags'
import { tagDraft, draftHasTags, saveMyTags } from '../lib/bookTags'
import { todayISO } from '../lib/readingStatus'

const FORMATS = [
  { value: 'hardcover', label: 'Hardcover' },
  { value: 'paperback', label: 'Paperback' },
  { value: 'ebook', label: 'Ebook / Kindle' },
  { value: 'audiobook', label: 'Audiobook' },
]
const STATUSES = [
  { value: 'want_to_read', label: 'Want to read' },
  { value: 'currently_reading', label: 'Currently reading' },
  { value: 'read', label: 'Read' },
  { value: 'paused_dnf', label: 'Paused / DNF' },
]

const field = {
  width: '100%', padding: '10px 12px', borderRadius: '10px', border: `1px solid ${T.goldBorder}`,
  background: T.surface, color: T.white, fontSize: '14px', boxSizing: 'border-box', fontFamily: 'inherit',
}
const label = { display: 'block', color: T.goldLight, fontSize: '13px', fontWeight: 600, marginBottom: '6px' }
const button = { padding: '10px 16px', borderRadius: '9px', border: `1px solid ${T.goldBorder}`, background: T.surface, color: T.goldLight, cursor: 'pointer', fontSize: '13px', fontFamily: 'inherit' }
const pill = on => ({ ...button, flex: 1, background: on ? T.gold : 'transparent', color: on ? '#28121f' : T.subtle, borderColor: on ? T.gold : T.goldBorder, fontWeight: on ? 700 : 400 })

// book: { title, author, series, seriesPosition, isbn, cover, description, publisher, year, discoveryId }
// editable: true for "Add it by hand" (title/author/series can be typed)
// boughtIt: the book is already on your TBR and you just bought it -> owned is fixed to yes
export default function AddToTbrDialog({ book, editable = false, boughtIt = false, initialStatus = 'want_to_read', onClose, onAdded }) {
  const [form, setForm] = useState({
    title: book?.title || '', author: book?.author || '', series: book?.series || '',
    seriesPosition: book?.seriesPosition ?? '',
  })
  const [owned, setOwned] = useState(boughtIt)
  const [format, setFormat] = useState('')
  const [status, setStatus] = useState(initialStatus)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [tags, setTags] = useState(() => tagDraft(null))

  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape' && !saving) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, saving])

  async function submit(event) {
    event.preventDefault()
    if (!form.title.trim()) { setError('Enter a title.'); return }
    if (owned && !format) { setError('Pick the format you own.'); return }
    setSaving(true)
    setError('')
    try {
      const result = await addToTbr({
        ...book, ...form, seriesPosition: form.seriesPosition === '' ? null : Number(form.seriesPosition),
        owned, format: format || null, status, today: todayISO(),
      })
      if (draftHasTags(tags) && result.workId) {
        try { await saveMyTags(result.workId, { tags, partial: true }) } catch (err) { alert(`The book was added, but your tags weren't saved: ${err.message}`) }
      }
      await onAdded(result, { owned })
    } catch (err) {
      setError(err?.message || 'Adding failed.')
      setSaving(false)
    }
  }

  const update = (name, value) => setForm(current => ({ ...current, [name]: value }))

  return (
    <div
      role="dialog" aria-modal="true" aria-label={`Add ${form.title || 'a book'} to your TBR`}
      onClick={event => { if (event.target === event.currentTarget && !saving) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 70, background: 'rgba(10,5,9,0.72)', display: 'grid', placeItems: 'center', padding: '16px' }}
    >
      <form onSubmit={submit} style={{
        background: T.bg, border: `1px solid ${T.goldBorder}`, borderRadius: '16px', width: '100%', maxWidth: '460px',
        maxHeight: '90vh', overflowY: 'auto', padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '14px',
        boxSizing: 'border-box',
      }}>
        <div>
          <div style={{ color: T.gold, fontSize: '11px', letterSpacing: '0.12em', textTransform: 'uppercase' }}>{boughtIt ? 'I bought it' : 'Add to my TBR'}</div>
          {!editable && (
            <>
              <h2 style={{ fontFamily: 'var(--heading)', color: T.white, margin: '4px 0 0', fontSize: '21px' }}>{form.title}</h2>
              {form.author && <div style={{ color: T.muted, fontSize: '13px', marginTop: '2px' }}>{form.author}</div>}
            </>
          )}
        </div>

        {editable && (
          <>
            <div>
              <label style={label} htmlFor="add-title">Title</label>
              <input id="add-title" required value={form.title} onChange={e => update('title', e.target.value)} placeholder="Frozen on Second" style={field} />
            </div>
            <div>
              <label style={label} htmlFor="add-author">Author</label>
              <input id="add-author" value={form.author} onChange={e => update('author', e.target.value)} placeholder="C.L. Rose" style={field} />
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <div style={{ flex: 3 }}>
                <label style={label} htmlFor="add-series">Series <span style={{ color: T.muted, fontWeight: 400 }}>(optional)</span></label>
                <input id="add-series" value={form.series} onChange={e => update('series', e.target.value)} placeholder="Seasonal Swoon" style={field} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={label} htmlFor="add-position">Book #</label>
                <input id="add-position" inputMode="decimal" value={form.seriesPosition} onChange={e => update('seriesPosition', e.target.value)} placeholder="1" style={field} />
              </div>
            </div>
          </>
        )}

        {!boughtIt && <div>
          <span style={label}>Do you own it?</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" aria-pressed={!owned} onClick={() => setOwned(false)} style={pill(!owned)}>Not yet</button>
            <button type="button" aria-pressed={owned} onClick={() => setOwned(true)} style={pill(owned)}>Yes, I own it</button>
          </div>
          {owned && <p style={{ color: T.muted, fontSize: '12px', margin: '6px 0 0' }}>It'll also be added to your Library.</p>}
        </div>}
        {boughtIt && <p style={{ color: T.muted, fontSize: '13px', margin: 0 }}>It'll be added to your Library in this format and stay on your TBR.</p>}

        <div>
          <label style={label} htmlFor="add-format">{owned ? 'Format you own' : 'Format you want to read'}</label>
          <select id="add-format" value={format} onChange={e => setFormat(e.target.value)} style={field}>
            <option value="">{owned ? 'Choose a format…' : 'Any format'}</option>
            {FORMATS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>

        <div>
          <label style={label} htmlFor="add-status">Reading status</label>
          <select id="add-status" value={status} onChange={e => setStatus(e.target.value)} style={field}>
            {STATUSES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>

        <OptionalTags draft={tags} setDraft={setTags} />

        {error && <div role="alert" style={{ color: '#f3b3b9', fontSize: '13px' }}>{error}</div>}

        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button type="button" disabled={saving} onClick={onClose} style={{ ...button, color: T.muted }}>Cancel</button>
          <button type="submit" disabled={saving} style={{ ...button, background: T.gold, color: '#28121f', border: 'none', fontWeight: 700 }}>
            {saving ? 'Saving…' : boughtIt ? 'Add to my Library' : 'Add to my TBR'}
          </button>
        </div>
      </form>
    </div>
  )
}
