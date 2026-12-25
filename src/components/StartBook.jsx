// "Start a book": find a book (your lists first, then online) and mark it In progress in two taps.
// Made for Kindle Unlimited, library and borrowed reads you don't own.

import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'
import { fetchAll } from '../lib/fetchAll'
import { addToTbr } from '../lib/addToTbr'
import { ENTRY_FIELDS, READ_VIA, READ_VIA_LABELS, todayISO } from '../lib/readingStatus'

const FORMATS = [
  { value: 'ebook', label: 'Ebook' }, { value: 'audiobook', label: 'Audiobook' },
  { value: 'paperback', label: 'Paperback' }, { value: 'hardcover', label: 'Hardcover' },
]
const field = { width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: '10px', border: `1px solid ${T.goldBorder}`, background: T.card, color: T.white, fontFamily: 'Georgia, serif' }
const pill = on => ({ padding: '7px 11px', borderRadius: '999px', fontSize: '12px', cursor: 'pointer', fontFamily: 'Georgia, serif', border: `1px solid ${on ? T.gold : T.goldBorder}`, background: on ? T.gold : 'transparent', color: on ? '#28121f' : T.muted, fontWeight: on ? 700 : 400 })
const norm = value => String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

async function searchOpenLibrary(term) {
  try {
    const response = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(term)}&fields=key,title,author_name,first_publish_year,publisher,isbn,cover_i&limit=12`)
    if (!response.ok) return []
    const data = await response.json()
    return (data.docs || []).map(book => ({
      key: book.key, title: book.title, author: (book.author_name || [])[0] || '', isbn: (book.isbn || [])[0] || null,
      cover: book.cover_i ? `https://covers.openlibrary.org/b/id/${book.cover_i}-M.jpg` : null,
      description: null, publisher: (book.publisher || [])[0] || null, year: book.first_publish_year || null,
    })).filter(book => book.title)
  } catch {
    return []
  }
}

// Google Books first; Open Library if Google has nothing (or is busy)
async function searchOnline(term) {
  const google = await searchGoogle(term)
  return google.length ? google : searchOpenLibrary(term)
}

async function searchGoogle(term) {
  try {
    const response = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(term)}&maxResults=12&printType=books`)
    if (!response.ok) return []
    const data = await response.json()
    return (data.items || []).map(item => {
      const info = item.volumeInfo || {}
      const isbn = (info.industryIdentifiers || []).find(id => id.type === 'ISBN_13') || (info.industryIdentifiers || [])[0]
      return {
        key: item.id, title: info.title + (info.subtitle && info.title.length < 40 ? `: ${info.subtitle}` : ''), author: (info.authors || [])[0] || '',
        cover: info.imageLinks?.thumbnail?.replace('http://', 'https://') || null, isbn: isbn?.identifier || null,
        description: info.description || null, publisher: info.publisher || null, year: Number(String(info.publishedDate || '').slice(0, 4)) || null,
      }
    }).filter(book => book.title)
  } catch {
    return []
  }
}

// onStarted(entry) is called after the book is saved as In progress.
export default function StartBook({ onClose, onStarted }) {
  const [query, setQuery] = useState('')
  const [mine, setMine] = useState([])
  const [online, setOnline] = useState([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState('')
  const [chosen, setChosen] = useState(null)
  const [via, setVia] = useState('kindle_unlimited')
  const [format, setFormat] = useState('ebook')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const timer = useRef(null)

  useEffect(() => {
    let active = true
    async function load() {
      const { data: { user } } = await supabase.auth.getUser()
      const [entries, books] = await Promise.all([
        fetchAll(() => supabase.from('tbr_entries').select(ENTRY_FIELDS).eq('user_id', user.id).order('id', { ascending: true })),
        fetchAll(() => supabase.from('books').select('work_id').eq('owner_id', user.id).not('work_id', 'is', null).order('id', { ascending: true })),
      ])
      const ids = [...new Set([...(entries.data || []).map(entry => entry.work_id), ...(books.data || []).map(book => book.work_id)])]
      const works = []
      for (let i = 0; i < ids.length; i += 300) {
        const { data } = await supabase.from('works').select('id, title, primary_author, series_name, series_position, cover_image_url').in('id', ids.slice(i, i + 300))
        works.push(...(data || []))
      }
      const entryByWork = new Map((entries.data || []).map(entry => [entry.work_id, entry]))
      const owned = new Set((books.data || []).map(book => book.work_id))
      if (active) setMine(works.map(work => ({ ...work, entry: entryByWork.get(work.id) || null, owned: owned.has(work.id), key: norm(`${work.title} ${work.primary_author} ${work.series_name}`) })))
    }
    load().catch(err => active && setError(err.message))
    return () => { active = false }
  }, [])

  const q = norm(query)
  const mineMatches = useMemo(() => (q.length < 2 ? [] : mine.filter(work => q.split(' ').every(word => work.key.includes(word))).slice(0, 8)), [q, mine])

  function onType(value) {
    setQuery(value)
    clearTimeout(timer.current)
    if (norm(value).length < 3) { setOnline([]); setSearched(''); return }
    timer.current = setTimeout(async () => {
      setSearching(true)
      setOnline(await searchOnline(value))
      setSearched(value)
      setSearching(false)
    }, 500)
  }

  function choose(book) {
    setChosen(book)
    if (book.owned) { setVia('owned') }
  }

  async function start() {
    setSaving(true)
    setError('')
    try {
      const today = todayISO()
      const changes = { status: 'currently_reading', read_via: via, read_format: format || null, snoozed_until: null }
      let entry
      if (chosen.id) {
        // One of your books: switch it to In progress (adds it to your list if needed)
        const existing = chosen.entry
        if (existing) {
          const { data, error: saveError } = await supabase.from('tbr_entries')
            .update({ ...changes, started_at: existing.status === 'currently_reading' && existing.started_at ? existing.started_at : today })
            .eq('id', existing.id).select(ENTRY_FIELDS).single()
          if (saveError) throw saveError
          entry = data
        } else {
          const { data: { user } } = await supabase.auth.getUser()
          const { data, error: saveError } = await supabase.from('tbr_entries')
            .insert({ user_id: user.id, work_id: chosen.id, added_via: 'manual', started_at: today, ...changes }).select(ENTRY_FIELDS).single()
          if (saveError) throw saveError
          entry = data
        }
      } else {
        // Found online: add it (in your Library only if you own it), then mark how you're reading it
        const result = await addToTbr({
          title: chosen.title, author: chosen.author, cover: chosen.cover, isbn: chosen.isbn, description: chosen.description,
          publisher: chosen.publisher, year: chosen.year, owned: via === 'owned', format: via === 'owned' ? (format || 'ebook') : format,
          status: 'currently_reading', today,
        })
        const { data, error: saveError } = await supabase.from('tbr_entries').update(changes)
          .eq('work_id', result.workId).eq('status', 'currently_reading').select(ENTRY_FIELDS)
        if (saveError) throw saveError
        entry = (data || [])[0]
      }
      onStarted?.(entry, chosen)
      onClose()
    } catch (err) {
      setError(err.message || 'Could not start this book.')
      setSaving(false)
    }
  }

  const row = { display: 'flex', gap: '10px', alignItems: 'center', width: '100%', textAlign: 'left', padding: '8px', borderRadius: '10px', border: `1px solid ${T.goldBorder}`, background: T.card, color: T.white, cursor: 'pointer', fontFamily: 'Georgia, serif' }
  const thumb = cover => <div style={{ width: '34px', height: '50px', flexShrink: 0, borderRadius: '4px', overflow: 'hidden', background: T.surface, display: 'grid', placeItems: 'center' }}>{cover ? <img src={cover} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : '📕'}</div>

  return (
    <div role="dialog" aria-modal="true" aria-label="Start a book" onClick={event => { if (event.target === event.currentTarget && !saving) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 160, background: 'rgba(10,5,9,0.78)', overflowY: 'auto', padding: '16px' }}>
      <div style={{ background: T.surface, border: `1px solid ${T.goldBorder}`, borderRadius: '18px', maxWidth: '520px', margin: '24px auto', padding: '18px', fontFamily: 'Georgia, serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '10px' }}>
          <h2 style={{ color: T.goldLight, fontSize: '20px', margin: 0, flex: 1 }}>📖 Start a book</h2>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', color: T.muted, fontSize: '22px', cursor: 'pointer' }}>×</button>
        </div>

        {!chosen ? (
          <>
            <input autoFocus value={query} onChange={event => onType(event.target.value)} placeholder="Title or author…" aria-label="Search for a book" style={field} />
            {mineMatches.length > 0 && (
              <>
                <div style={{ color: T.subtle, fontSize: '11px', letterSpacing: '0.1em', textTransform: 'uppercase', margin: '14px 0 6px' }}>Your books</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {mineMatches.map(work => (
                    <button key={work.id} onClick={() => choose(work)} style={row}>
                      {thumb(work.cover_image_url)}
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontSize: '14px' }}>{work.title}</span>
                        <span style={{ display: 'block', color: T.muted, fontSize: '12px' }}>{work.primary_author}{work.entry ? ` · ${work.entry.status === 'read' ? 'read before' : work.entry.status === 'currently_reading' ? 'already reading' : 'on your TBR'}` : work.owned ? ' · in your Library' : ''}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {(online.length > 0 || searching) && (
              <>
                <div style={{ color: T.subtle, fontSize: '11px', letterSpacing: '0.1em', textTransform: 'uppercase', margin: '14px 0 6px' }}>{searching ? 'Searching online…' : 'Found online'}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {online.map(book => (
                    <button key={book.key} onClick={() => choose(book)} style={row}>
                      {thumb(book.cover)}
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontSize: '14px' }}>{book.title}</span>
                        <span style={{ display: 'block', color: T.muted, fontSize: '12px' }}>{book.author}{book.year ? ` · ${book.year}` : ''}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {!searching && searched && norm(searched) === q && !online.length && (
              <p style={{ color: T.subtle, fontSize: '12px', margin: '12px 0 0' }}>Nothing found online for that. Try fewer words, or just the title.</p>
            )}
            {q.length < 2 && <p style={{ color: T.subtle, fontSize: '12px', margin: '12px 0 0' }}>Your own books show first, then books found online.</p>}
          </>
        ) : (
          <>
            <div style={{ ...row, cursor: 'default' }}>
              {thumb(chosen.cover_image_url || chosen.cover)}
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '15px' }}>{chosen.title}</span>
                <span style={{ display: 'block', color: T.muted, fontSize: '12px' }}>{chosen.primary_author || chosen.author}</span>
              </span>
              <button onClick={() => setChosen(null)} style={{ background: 'none', border: 'none', color: T.tealLight, cursor: 'pointer', textDecoration: 'underline', fontSize: '12px' }}>change</button>
            </div>
            <div style={{ color: T.goldLight, fontSize: '13px', fontWeight: 'bold', margin: '16px 0 8px' }}>How are you reading it?</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {READ_VIA.map(option => (
                <button key={option.value} aria-pressed={via === option.value} onClick={() => { setVia(option.value); if (option.format) setFormat(option.format) }} style={pill(via === option.value)}>
                  {option.icon} {option.label}
                </button>
              ))}
            </div>
            <div style={{ color: T.goldLight, fontSize: '13px', fontWeight: 'bold', margin: '14px 0 8px' }}>Format</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {FORMATS.map(option => <button key={option.value} aria-pressed={format === option.value} onClick={() => setFormat(option.value)} style={pill(format === option.value)}>{option.label}</button>)}
            </div>
            {via !== 'owned' && !chosen.owned && (
              <p style={{ color: T.subtle, fontSize: '12px', margin: '12px 0 0' }}>{READ_VIA_LABELS[via]} books aren't added to your Library, so they never count as owned.</p>
            )}
            {via === 'owned' && !chosen.owned && !chosen.id && (
              <p style={{ color: T.subtle, fontSize: '12px', margin: '12px 0 0' }}>It'll be added to your Library as {format === 'audiobook' ? 'an audiobook' : `a ${format}`}.</p>
            )}
            <button onClick={start} disabled={saving} style={{ width: '100%', marginTop: '18px', padding: '13px', borderRadius: '12px', border: 'none', background: T.teal, color: T.white, fontWeight: 'bold', fontSize: '15px', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>
              {saving ? 'Starting…' : '📖 Start reading today'}
            </button>
          </>
        )}
        {error && <p role="alert" style={{ color: T.danger, fontSize: '13px', margin: '12px 0 0' }}>{error}</p>}
      </div>
    </div>
  )
}
