import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'
import BarcodeScanner from './BarcodeScanner'
import CoverUpload from './CoverUpload'
import Autocomplete from './Autocomplete'
import { cleanGoodreadsTitle, normalizeText } from '../lib/goodreadsMatching'
import OptionalTags from './OptionalTags'
import { tagDraft, draftHasTags, saveMyTags } from '../lib/bookTags'

// The catalog book with the same title (ignoring "(...)" endings) and author, if any.
async function findCatalogWork(title, author) {
  const clean = cleanGoodreadsTitle(title)
  if (!clean) return null
  const { data } = await supabase.from('works').select('id, title, primary_author')
    .ilike('title', `${clean.replace(/[%_\\]/g, ' ').slice(0, 60)}%`).limit(50)
  const match = (data || []).find(work =>
    normalizeText(cleanGoodreadsTitle(work.title)) === normalizeText(clean) &&
    (!author || !work.primary_author || normalizeText(work.primary_author) === normalizeText(author)))
  return match?.id || null
}

// Add a book to your Library. Also used by On the Way ("Mark as Received"),
// which passes the order's details in `initial`.
// The new Library book is linked to the matching catalog book when there is
// one (e.g. it's already on your TBR), so it shows as owned there too.
export default function AddBookModal({ onClose, onSave, userId, initial = {}, heading = 'Add a Book', saveLabel = '✨ Add to My Library' }) {
  const [form, setForm] = useState({ title: '', author: '', series: '', volume_number: '', edition_name: '', isbn: '', publisher: '', publication_year: '', format: 'hardcover', special_features: '', notes: '', cover_image_url: '', ...initial })
  const [loading, setLoading] = useState(false)
  const [searching, setSearching] = useState(false)
  const [showScanner, setShowScanner] = useState(false)
  const [authorSuggestions, setAuthorSuggestions] = useState([])
  const [seriesSuggestions, setSeriesSuggestions] = useState([])
  const [tags, setTags] = useState(() => tagDraft(null))

  useEffect(() => {
    async function fetchSuggestions() {
      const { data } = await supabase.from('books').select('author, series').eq('owner_id', userId)
      if (data) {
        setAuthorSuggestions([...new Set(data.map(b => b.author?.trim()).filter(Boolean))])
        setSeriesSuggestions([...new Set(data.map(b => b.series?.trim()).filter(Boolean))])
      }
    }
    fetchSuggestions()
  }, [userId])

  function update(field, value) { setForm(f => ({ ...f, [field]: value })) }

  async function searchISBN(isbnOverride) {
    const raw = isbnOverride !== undefined ? isbnOverride : form.isbn
    const isbnToSearch = raw.trim().replace(/[^0-9X]/gi, '')
    if (!isbnToSearch) return
    setSearching(true)
    try {
      const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbnToSearch}`)
      const data = await res.json()
      if (data.items?.length > 0) {
        const book = data.items[0].volumeInfo
        setForm(f => ({ ...f, isbn: isbnToSearch, title: book.title || f.title, author: book.authors?.[0] || f.author, publisher: book.publisher || f.publisher, publication_year: book.publishedDate?.slice(0, 4) || f.publication_year, cover_image_url: book.imageLinks?.thumbnail?.replace('http:', 'https:') || f.cover_image_url }))
        setSearching(false)
        return
      }
      const res2 = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbnToSearch}&format=json&jscmd=data`)
      const data2 = await res2.json()
      const book2 = data2[`ISBN:${isbnToSearch}`]
      if (book2) {
        setForm(f => ({ ...f, isbn: isbnToSearch, title: book2.title || f.title, author: book2.authors?.[0]?.name || f.author, publisher: book2.publishers?.[0]?.name || f.publisher, publication_year: book2.publish_date?.slice(-4) || f.publication_year, cover_image_url: book2.cover?.large || book2.cover?.medium || f.cover_image_url }))
        setSearching(false)
        return
      }
      alert(`No book found for ISBN: ${isbnToSearch}. Try entering details manually.`)
    } catch { alert('Could not search. Please enter details manually.') }
    setSearching(false)
  }

  async function handleSave() {
    if (!form.title) return alert('Please enter a title.')
    setLoading(true)
    const { data: existing } = await supabase
      .from('books').select('id, title, edition_name')
      .eq('owner_id', userId).ilike('title', form.title.trim())
    // Adding another format of a book you own (from the Library's copies sheet) needs no warning.
    if (existing?.length > 0 && !form.work_id) {
      const editions = existing.map(b => b.edition_name ? `${b.title} (${b.edition_name})` : b.title).join(', ')
      const proceed = confirm(`You already have this title in your library:\n${editions}\n\nDo you want to add another version anyway?`)
      if (!proceed) { setLoading(false); return }
    }
    const workId = form.work_id || await findCatalogWork(form.title, form.author)
    const { data: saved, error } = await supabase.from('books').insert({
      ...form, owner_id: userId, publication_year: form.publication_year ? parseInt(form.publication_year) : null,
      ...(workId ? { work_id: workId } : {}),
    }).select('id, title, work_id').single()
    if (error) { alert('Error: ' + error.message); setLoading(false); return }
    // Your tags (if you picked any) — only the types you filled in; the Sommelier fills the rest later.
    if (draftHasTags(tags) && saved.work_id) {
      try { await saveMyTags(saved.work_id, { tags, partial: true }) } catch (err) { alert(`The book was added, but your tags weren't saved: ${err.message}`) }
    }
    setLoading(false)
    onSave(saved)
  }

  const inputStyle = { width: '100%', padding: '10px 12px', borderRadius: '8px', border: `1px solid ${T.tealBorder}`, background: 'rgba(255,255,255,0.05)', color: T.white, fontSize: '14px', boxSizing: 'border-box', outline: 'none', fontFamily: 'Georgia, serif' }
  const labelStyle = { display: 'block', color: T.tealLight, fontWeight: 'bold', marginBottom: '6px', fontSize: '13px' }

  return (
    <>
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 100, overflowY: 'auto', padding: '20px' }}>
        <div style={{ background: T.surface, borderRadius: '20px', maxWidth: '480px', margin: '0 auto', overflow: 'hidden', border: `1px solid ${T.tealBorder}` }}>
          <div style={{ background: T.header, padding: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ color: T.white, margin: 0, fontSize: '20px' }}>{heading}</h2>
            <button onClick={onClose} style={{ background: 'none', border: 'none', color: T.white, fontSize: '24px', cursor: 'pointer' }}>×</button>
          </div>
          <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={labelStyle}>ISBN (optional — auto-fills details)</label>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                <input value={form.isbn} onChange={e => update('isbn', e.target.value)} placeholder="e.g. 9780385737951" style={{ ...inputStyle, flex: 1 }} />
                <button onClick={() => searchISBN(form.isbn)} disabled={searching} style={{ background: searching ? T.tealDim : T.teal, color: T.white, border: 'none', borderRadius: '8px', padding: '10px 14px', cursor: 'pointer', fontSize: '13px', whiteSpace: 'nowrap' }}>
                  {searching ? '🔍...' : 'Look up'}
                </button>
              </div>
              <button onClick={() => setShowScanner(true)} style={{ width: '100%', padding: '10px', borderRadius: '8px', background: T.goldDim, color: T.goldLight, border: `1px solid ${T.goldBorder}`, cursor: 'pointer', fontFamily: 'Georgia, serif', fontSize: '13px', fontWeight: 'bold' }}>
                📷 Scan Barcode Instead
              </button>
            </div>
            <div><label style={labelStyle}>Title *</label><input value={form.title} onChange={e => update('title', e.target.value)} placeholder="Book title" style={inputStyle} /></div>
            <div>
              <label style={labelStyle}>Author</label>
              <Autocomplete value={form.author} onChange={v => update('author', v)} suggestions={authorSuggestions} placeholder="Author name" style={inputStyle} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={labelStyle}>Series</label>
                <Autocomplete value={form.series} onChange={v => update('series', v)} suggestions={seriesSuggestions} placeholder="Series name" style={inputStyle} />
              </div>
              <div><label style={labelStyle}>Volume #</label><input value={form.volume_number} onChange={e => update('volume_number', e.target.value)} placeholder="e.g. 1" style={inputStyle} /></div>
            </div>
            <div><label style={labelStyle}>Edition Name</label><input value={form.edition_name} onChange={e => update('edition_name', e.target.value)} placeholder="e.g. Fairyloot Exclusive" style={inputStyle} /></div>
            <div><label style={labelStyle}>Format</label>
              <select value={form.format} onChange={e => update('format', e.target.value)} style={inputStyle}>
                <option value="hardcover">Hardcover</option>
                <option value="paperback">Paperback</option>
                <option value="ebook">Ebook</option>
                <option value="audiobook">Audiobook</option>
              </select>
            </div>
            <div><label style={labelStyle}>Special Features</label><input value={form.special_features} onChange={e => update('special_features', e.target.value)} placeholder="e.g. Sprayed edges, foiling, signed" style={inputStyle} /></div>
            <div>
              <label style={labelStyle}>Cover Image</label>
              <CoverUpload currentUrl={form.cover_image_url} onUploaded={url => update('cover_image_url', url)} />
              <input value={form.cover_image_url} onChange={e => update('cover_image_url', e.target.value)} placeholder="Or paste image URL" style={{ ...inputStyle, marginTop: '8px' }} />
            </div>
            <div><label style={labelStyle}>Notes</label><textarea value={form.notes} onChange={e => update('notes', e.target.value)} placeholder="Any extra notes..." rows={3} style={{ ...inputStyle, resize: 'vertical' }} /></div>
            <OptionalTags draft={tags} setDraft={setTags} />
            <button onClick={handleSave} disabled={loading} style={{ width: '100%', padding: '14px', borderRadius: '10px', background: T.teal, color: T.white, border: 'none', fontSize: '16px', fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif', boxShadow: '0 4px 15px rgba(13,148,136,0.4)' }}>
              {loading ? 'Saving...' : saveLabel}
            </button>
          </div>
        </div>
      </div>
      {showScanner && (
        <BarcodeScanner
          onDetected={(code) => { setShowScanner(false); searchISBN(code) }}
          onClose={() => setShowScanner(false)}
        />
      )}
    </>
  )
}