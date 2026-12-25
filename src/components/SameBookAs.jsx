// "Same book as…": pick the real book this one duplicates, choose which one to keep, merge.
// The reading history, dates, copies and tags all end up on the kept book.

import { useMemo, useState } from 'react'
import { T } from '../lib/theme'
import { mergeBooks } from '../lib/bookActions'

const norm = value => String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const STATUS = { read: 'read', currently_reading: 'reading', want_to_read: 'TBR', paused_dnf: 'DNF' }

// book: { workId, title, author }   books: [{ workId, title, author, status, finishedAt }]
// preset: a book to merge with straight away (from "possible duplicates")
export default function SameBookAs({ book, books, preset = null, onClose, onMerged }) {
  const [query, setQuery] = useState('')
  const [other, setOther] = useState(preset)
  const [keepId, setKeepId] = useState(preset?.workId || null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const matches = useMemo(() => {
    const q = norm(query)
    const pool = books.filter(item => item.workId !== book.workId)
    if (q.length < 2) {
      // Suggest books with a shared title word first
      const words = norm(book.title).split(' ').filter(word => word.length > 3)
      return pool.filter(item => words.some(word => norm(item.title).includes(word))).slice(0, 8)
    }
    return pool.filter(item => q.split(' ').every(word => norm(`${item.title} ${item.author}`).includes(word))).slice(0, 10)
  }, [query, books, book])

  function pick(item) { setOther(item); setKeepId(item.workId) }

  async function merge() {
    setSaving(true)
    setError('')
    try {
      const dupId = keepId === book.workId ? other.workId : book.workId
      await mergeBooks(keepId, dupId)
      onMerged?.(keepId, dupId)
      onClose()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  const option = item => (
    <label key={item.workId} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '10px', borderRadius: '10px', cursor: 'pointer',
      border: `1px solid ${keepId === item.workId ? T.gold : T.goldBorder}`, background: keepId === item.workId ? 'rgba(190,153,88,0.12)' : T.card }}>
      <input type="radio" name="keep" checked={keepId === item.workId} onChange={() => setKeepId(item.workId)} style={{ marginTop: '3px' }} />
      <span>
        <span style={{ display: 'block', color: T.white, fontSize: '14px' }}>{item.title}</span>
        <span style={{ display: 'block', color: T.muted, fontSize: '12px' }}>{item.author || 'no author'}{item.status ? ` · ${STATUS[item.status] || item.status}` : ''}{item.finishedAt ? ` · finished ${item.finishedAt}` : ''}</span>
      </span>
    </label>
  )

  return (
    <div role="dialog" aria-modal="true" aria-label="Same book as" onClick={event => { if (event.target === event.currentTarget && !saving) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 170, background: 'rgba(10,5,9,0.8)', overflowY: 'auto', padding: '16px' }}>
      <div style={{ background: T.surface, border: `1px solid ${T.goldBorder}`, borderRadius: '18px', maxWidth: '480px', margin: '24px auto', padding: '18px', fontFamily: 'Georgia, serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '8px' }}>
          <h2 style={{ color: T.goldLight, fontSize: '19px', margin: 0, flex: 1 }}>🔗 Same book as…</h2>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', color: T.muted, fontSize: '22px', cursor: 'pointer' }}>×</button>
        </div>
        {!other ? (
          <>
            <p style={{ color: T.muted, fontSize: '13px', margin: '0 0 10px' }}>Which of your books is “{book.title}” really?</p>
            <input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Search your books…" aria-label="Search your books"
              style={{ width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: '10px', border: `1px solid ${T.goldBorder}`, background: T.card, color: T.white, fontFamily: 'Georgia, serif' }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px' }}>
              {matches.map(item => (
                <button key={item.workId} onClick={() => pick(item)} style={{ textAlign: 'left', padding: '9px 10px', borderRadius: '10px', border: `1px solid ${T.goldBorder}`, background: T.card, color: T.white, cursor: 'pointer', fontFamily: 'Georgia, serif' }}>
                  <span style={{ display: 'block', fontSize: '14px' }}>{item.title}</span>
                  <span style={{ display: 'block', color: T.muted, fontSize: '12px' }}>{item.author}{item.status ? ` · ${STATUS[item.status] || item.status}` : ''}</span>
                </button>
              ))}
              {norm(query).length >= 2 && !matches.length && <p style={{ color: T.subtle, fontSize: '12px' }}>No match in your books.</p>}
            </div>
          </>
        ) : (
          <>
            <p style={{ color: T.muted, fontSize: '13px', margin: '0 0 10px' }}>These become one book. Which title should it keep?</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {option(other)}
              {option(book)}
            </div>
            <p style={{ color: T.subtle, fontSize: '12px', margin: '10px 0 0', lineHeight: 1.5 }}>
              The reading status, dates, copies and tags move onto the one you keep. The other is removed (a backup is kept).
            </p>
            <div style={{ display: 'flex', gap: '8px', marginTop: '14px' }}>
              {!preset && <button onClick={() => setOther(null)} disabled={saving} style={{ flex: 1, padding: '11px', borderRadius: '10px', border: `1px solid ${T.goldBorder}`, background: 'transparent', color: T.muted, cursor: 'pointer', fontFamily: 'Georgia, serif' }}>Back</button>}
              <button onClick={merge} disabled={saving || !keepId} style={{ flex: 2, padding: '11px', borderRadius: '10px', border: 'none', background: T.teal, color: T.white, fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>
                {saving ? 'Merging…' : 'Merge into one book'}
              </button>
            </div>
          </>
        )}
        {error && <p role="alert" style={{ color: T.danger, fontSize: '13px', margin: '12px 0 0' }}>{error}</p>}
      </div>
    </div>
  )
}
