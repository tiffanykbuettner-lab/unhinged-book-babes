
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'
import AddToTbrDialog from './AddToTbrDialog'

const inputStyle = {
  padding: '11px 13px',
  borderRadius: '10px',
  border: `1px solid ${T.goldBorder}`,
  background: T.surface,
  color: T.white,
  fontSize: '14px',
}

const buttonStyle = {
  padding: '10px 14px',
  borderRadius: '9px',
  border: `1px solid ${T.goldBorder}`,
  background: T.surface,
  color: T.goldLight,
  cursor: 'pointer',
  fontSize: '13px',
}

function getIsbn(volumeInfo, type) {
  return volumeInfo.industryIdentifiers?.find(item => item.type === type)?.identifier || null
}

function getYear(publishedDate) {
  const match = publishedDate?.match(/^\d{4}/)
  return match ? Number(match[0]) : null
}

function scoreBookResult(item, searchTerm) {
  const volume = item.volumeInfo ?? {}
  const normalize = value =>
    (value ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()

  const term = normalize(searchTerm)
  const title = normalize(volume.title)
  const authors = normalize((volume.authors ?? []).join(' '))
  const words = term.split(' ').filter(Boolean)

  let score = 0

  if (title === term) score += 100
  else if (title.startsWith(term)) score += 60
  else if (title.includes(term)) score += 40
  else {
    const matchedWords = words.filter(word => title.includes(word)).length
    score += matchedWords * 8
  }

  if (authors.includes(term)) score += 35
  else if (words.some(word => authors.includes(word))) score += 5

  // Prefer standalone books over box sets, collections, and companion items.
  if (/\b(box set|collection|boxed set|omnibus|coloring book|tarot|companion guide|workbook)\b/i.test(volume.title ?? '')) {
    score -= 35
  }

  return score
}


const normalize = value => (value ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()

async function searchGoogle(term) {
  try {
    const response = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(term)}&maxResults=20&printType=books`)
    if (!response.ok) return []
    const data = await response.json()
    return (data.items ?? []).map(item => ({ ...item, source: 'google_books' }))
  } catch {
    return []
  }
}

async function searchOpenLibrary(term) {
  try {
    const response = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(term)}&fields=key,title,author_name,first_publish_year,publisher,isbn,cover_i&limit=20`)
    if (!response.ok) return []
    const data = await response.json()
    return (data.docs ?? []).map(book => ({
      id: `openlibrary:${book.key}`,
      source: 'open_library',
      volumeInfo: {
        title: book.title,
        authors: book.author_name ?? [],
        publisher: book.publisher?.[0] ?? null,
        publishedDate: book.first_publish_year ? String(book.first_publish_year) : null,
        industryIdentifiers: (book.isbn ?? []).slice(0, 4).map(isbn => ({ type: /^\d{13}$/.test(isbn) ? 'ISBN_13' : 'ISBN_10', identifier: isbn })),
        imageLinks: book.cover_i ? { thumbnail: `https://covers.openlibrary.org/b/id/${book.cover_i}-M.jpg` } : undefined,
      },
    }))
  } catch {
    return []
  }
}

// A search result in the shape the "Add to my TBR" pop-up expects
function toBook(item) {
  const volume = item.volumeInfo ?? {}
  return {
    title: volume.title || '',
    author: volume.authors?.join(', ') || '',
    isbn: getIsbn(volume, 'ISBN_13') || getIsbn(volume, 'ISBN_10'),
    cover: volume.imageLinks?.thumbnail?.replace(/^http:/, 'https:') || null,
    description: volume.description || null,
    publisher: volume.publisher || null,
    year: getYear(volume.publishedDate),
  }
}

export default function TBRDiscoveries({ onAdded }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searched, setSearched] = useState(false)
  const [discoveries, setDiscoveries] = useState([])
  const [loadingSearch, setLoadingSearch] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [adding, setAdding] = useState(null) // { book, editable, resultId }
  const [addedIds, setAddedIds] = useState(() => new Set())

  // Books saved from search before "Add to my TBR" existed
  useEffect(() => {
    let active = true
    supabase.auth.getUser().then(async ({ data: authData }) => {
      if (!authData?.user) return
      const { data, error: queryError } = await supabase
        .from('tbr_discoveries')
        .select('*')
        .eq('user_id', authData.user.id)
        .order('created_at', { ascending: false })
      if (!active) return
      if (queryError) setError(queryError.message)
      else setDiscoveries(data ?? [])
    })
    return () => { active = false }
  }, [])

  // Searches Google Books and Open Library together: indie and Kindle Unlimited
  // books are often only in one of them.
  async function searchBooks(event) {
    event.preventDefault()
    const term = query.trim()
    if (!term) return

    setLoadingSearch(true)
    setError('')
    setNotice('')
    setResults([])

    const [google, openLibrary] = await Promise.all([searchGoogle(term), searchOpenLibrary(term)])
    const seen = new Set()
    const merged = [...google, ...openLibrary].filter(item => {
      const volume = item.volumeInfo ?? {}
      const id = `${normalize(volume.title)}|${normalize(volume.authors?.[0])}`
      if (!volume.title || seen.has(id)) return false
      seen.add(id)
      return true
    })
    const ranked = merged
      .map((item, index) => ({ item, index, score: scoreBookResult(item, term) }))
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, 16)
      .map(result => result.item)

    setResults(ranked)
    setSearched(true)
    setLoadingSearch(false)
  }

  async function removeDiscovery(book) {
    if (!window.confirm(`Remove "${book.title}" from this list? Your TBR and Library won't change.`)) return
    setBusyId(book.id)
    setError('')
    try {
      const { error: deleteError } = await supabase.from('tbr_discoveries').delete().eq('id', book.id)
      if (deleteError) throw deleteError
      setDiscoveries(current => current.filter(item => item.id !== book.id))
    } catch (err) {
      setError(err?.message || 'Could not remove this book.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleAdded(result, { owned }) {
    const resultId = adding?.resultId
    const discoveryId = adding?.book?.discoveryId
    setAdding(null)
    if (resultId) setAddedIds(current => new Set(current).add(resultId))
    if (discoveryId) setDiscoveries(current => current.filter(item => item.id !== discoveryId))
    setNotice(
      result.alreadyOnTbr
        ? `"${result.title}" was already on your TBR — updated it.`
        : `Added "${result.title}" to your TBR${owned ? ' and your Library' : ''}.`
    )
    await onAdded?.()
  }

  const card = { display: 'flex', flexDirection: 'column', background: T.surface, border: `1px solid ${T.goldBorder}`, borderRadius: '13px', overflow: 'hidden' }
  const cover = { width: '100%', height: '170px', objectFit: 'contain', padding: '10px', boxSizing: 'border-box', background: 'rgba(0,0,0,0.12)' }

  return (
    <section style={{ marginTop: '36px' }}>
      <div style={{ marginBottom: '18px' }}>
        <p style={{ color: T.gold, letterSpacing: '0.14em', textTransform: 'uppercase', fontSize: '12px' }}>
          For your next bookish obsession
        </p>
        <h2 style={{ fontFamily: 'Georgia, serif', fontSize: '27px', color: T.white, margin: '6px 0' }}>
          Find a Book
        </h2>
        <p style={{ color: T.muted, lineHeight: 1.6, maxWidth: '650px' }}>
          Search Google Books and Open Library by title or author, then add it to your TBR. Can't find it? Add it by hand.
        </p>
      </div>

      {error && (
        <div role="alert" style={{ padding: '12px 14px', marginBottom: '14px', border: '1px solid #b66a6a', borderRadius: '10px', color: '#ffb8b8' }}>
          {error}
        </div>
      )}
      {notice && (
        <div role="status" style={{ padding: '12px 14px', marginBottom: '14px', border: `1px solid ${T.goldBorder}`, borderRadius: '10px', color: T.goldLight }}>
          ✓ {notice}
        </div>
      )}

      <form onSubmit={searchBooks} style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
        <input
          aria-label="Search books by title or author"
          placeholder="Search a title or author..."
          value={query}
          onChange={event => setQuery(event.target.value)}
          style={{ ...inputStyle, flex: '1 1 260px', minWidth: 0 }}
        />
        <button type="submit" disabled={loadingSearch || !query.trim()} style={buttonStyle}>
          {loadingSearch ? 'Searching…' : 'Search books'}
        </button>
        <button type="button" onClick={() => setAdding({ book: { title: query.trim() }, editable: true })} style={buttonStyle}>
          + Add by hand
        </button>
      </form>

      {searched && !loadingSearch && results.length === 0 && (
        <p style={{ color: T.muted, fontSize: '14px' }}>
          No matches.{' '}
          <button type="button" onClick={() => setAdding({ book: { title: query.trim() }, editable: true })}
            style={{ background: 'none', border: 'none', padding: 0, color: T.gold, textDecoration: 'underline', cursor: 'pointer', fontSize: '14px' }}>
            Add “{query.trim()}” by hand
          </button>
        </p>
      )}

      {results.length > 0 && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '10px', margin: '8px 0 12px' }}>
            <h3 style={{ color: T.goldLight, fontFamily: 'Georgia, serif', fontSize: '20px', margin: 0 }}>Search results</h3>
            <span style={{ color: T.muted, fontSize: '13px' }}>
              Not the right one?{' '}
              <button type="button" onClick={() => setAdding({ book: { title: query.trim() }, editable: true })}
                style={{ background: 'none', border: 'none', padding: 0, color: T.gold, textDecoration: 'underline', cursor: 'pointer', fontSize: '13px' }}>
                Add it by hand
              </button>
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '14px' }}>
            {results.map(item => {
              const volume = item.volumeInfo ?? {}
              const added = addedIds.has(item.id)
              return (
                <article key={item.id} style={card}>
                  {volume.imageLinks?.thumbnail ? (
                    <img src={volume.imageLinks.thumbnail.replace(/^http:/, 'https:')} alt={`Cover of ${volume.title || 'book'}`} loading="lazy" style={cover} />
                  ) : (
                    <div aria-hidden="true" style={{ height: '80px', display: 'grid', placeItems: 'center', fontSize: '30px' }}>📖</div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '14px', flex: 1 }}>
                    <h4 style={{ color: T.white, fontFamily: 'Georgia, serif', fontSize: '16px', lineHeight: 1.3, margin: 0 }}>{volume.title}</h4>
                    <p style={{ color: T.muted, fontSize: '13px', margin: 0 }}>{volume.authors?.join(', ') || 'Author not listed'}</p>
                    {volume.publishedDate && <p style={{ color: T.subtle, fontSize: '12px', margin: 0 }}>Published {volume.publishedDate}</p>}
                    <p style={{ color: T.subtle, fontSize: '11px', margin: 0 }}>{item.source === 'open_library' ? 'Open Library' : 'Google Books'}</p>
                    <button
                      type="button"
                      disabled={added}
                      onClick={() => setAdding({ book: toBook(item), resultId: item.id })}
                      style={{ ...buttonStyle, marginTop: 'auto', opacity: added ? 0.65 : 1 }}
                    >
                      {added ? '✓ On your TBR' : '+ Add to my TBR'}
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        </>
      )}

      {discoveries.length > 0 && (
        <div style={{ marginTop: '32px' }}>
          <h3 style={{ color: T.goldLight, fontFamily: 'Georgia, serif', fontSize: '22px', marginBottom: '4px' }}>
            Saved from search — not on your TBR yet
          </h3>
          <p style={{ color: T.muted, fontSize: '13px', margin: '0 0 14px' }}>
            These were saved before Find a Book added straight to your TBR. Move the ones you want; remove the rest.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '14px' }}>
            {discoveries.map(book => (
              <article key={book.id} style={card}>
                {book.cover_image_url ? (
                  <img src={book.cover_image_url} alt={`Cover of ${book.title}`} loading="lazy" style={cover} />
                ) : (
                  <div aria-hidden="true" style={{ height: '80px', display: 'grid', placeItems: 'center', fontSize: '30px' }}>📖</div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '14px', flex: 1 }}>
                  <h4 style={{ color: T.white, fontFamily: 'Georgia, serif', fontSize: '16px', lineHeight: 1.3, margin: 0 }}>{book.title}</h4>
                  {book.author && <p style={{ color: T.muted, fontSize: '13px', margin: 0 }}>{book.author}</p>}
                  <div style={{ display: 'flex', gap: '6px', marginTop: 'auto', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      disabled={busyId === book.id}
                      onClick={() => setAdding({ book: {
                        title: book.title, author: book.author || '', isbn: book.isbn_13 || book.isbn_10,
                        cover: book.cover_image_url, publisher: book.publisher, year: book.publication_year,
                        discoveryId: book.id,
                      } })}
                      style={{ ...buttonStyle, flex: 1 }}
                    >
                      Move to my TBR
                    </button>
                    <button type="button" disabled={busyId === book.id} onClick={() => removeDiscovery(book)} style={{ ...buttonStyle, color: T.muted }}>
                      Remove
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {adding && (
        <AddToTbrDialog
          book={adding.book}
          editable={adding.editable}
          onClose={() => setAdding(null)}
          onAdded={handleAdded}
        />
      )}
    </section>
  )
}
