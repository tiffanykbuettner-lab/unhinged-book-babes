/* global process */
// Cover lookups for "Find covers". No AI is used.
// Order: Amazon (Kindle ID) → Open Library (ISBN) → Google Books → Open Library (title + author).

const TIMEOUT_MS = 7000
const MIN_IMAGE_BYTES = 2000 // Amazon answers a missing cover with a tiny 1×1 image

const key = value => String(value ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// "Wins the Game — Lucas (The Andersons, Book 1): A Novel" -> "Wins the Game"
export function searchTitle(title) {
  return String(title || '')
    .replace(/\s*\([^()]*\)\s*$/, '')
    .split(/:|\s[—–-]\s/)[0]
    .trim()
}

const lastName = author => key(author).split(' ').filter(Boolean).pop() || ''

async function fetchWithTimeout(url, fetchImpl) {
  return fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'TheBookCellar/1.0 (personal library app)' } })
}

// Downloads an image and returns { bytes, contentType } or null if it isn't a real cover.
export async function downloadImage(url, fetchImpl = fetch) {
  try {
    const response = await fetchWithTimeout(url, fetchImpl)
    if (!response.ok) return null
    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim()
    if (!contentType.startsWith('image/') || contentType === 'image/gif') return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length < MIN_IMAGE_BYTES) return null
    return { bytes, contentType }
  } catch {
    return null
  }
}

async function fetchJson(url, fetchImpl) {
  try {
    const response = await fetchWithTimeout(url, fetchImpl)
    if (response.status === 429) return { limited: true }
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

function titleMatches(candidate, wanted) {
  const a = key(candidate)
  const b = key(wanted)
  return Boolean(a && b) && (a.includes(b) || b.includes(a))
}

function authorMatches(candidates, author) {
  const last = lastName(author)
  if (!last) return true
  return (candidates || []).some(name => key(name).split(' ').includes(last))
}

// Returns { image: { bytes, contentType }, source }, { limited: true } when Google's
// daily limit stopped the search (so the book can be tried again later), or null.
export async function findCover(book, fetchImpl = fetch) {
  const title = searchTitle(book.title)

  // 1. Amazon, from the Kindle ID (or an ISBN-10, which Amazon uses as the ID too)
  const amazonIds = [book.asin, /^[0-9]{9}[0-9X]$/i.test(book.isbn || '') ? book.isbn : null].filter(Boolean)
  for (const id of amazonIds) {
    const image = await downloadImage(`https://m.media-amazon.com/images/P/${encodeURIComponent(id)}.01._SCLZZZZZZZ_.jpg`, fetchImpl)
    if (image) return { image, source: 'amazon' }
  }

  // 2. Open Library by ISBN
  if (book.isbn) {
    const image = await downloadImage(`https://covers.openlibrary.org/b/isbn/${encodeURIComponent(book.isbn)}-L.jpg?default=false`, fetchImpl)
    if (image) return { image, source: 'openlibrary' }
  }

  if (!title) return null

  // 3. Google Books by title + author
  const googleKey = typeof process !== 'undefined' && process.env?.GOOGLE_BOOKS_API_KEY
  const last = lastName(book.author)
  const query = `intitle:${title}${last ? ` inauthor:${last}` : ''}`
  const google = await fetchJson(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=5&printType=books${googleKey ? `&key=${googleKey}` : ''}`, fetchImpl)
  for (const item of google?.items || []) {
    const info = item.volumeInfo || {}
    const link = info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail
    if (!link || !titleMatches(info.title, title) || !authorMatches(info.authors, book.author)) continue
    const url = link.replace(/^http:/, 'https:').replace(/&edge=curl/, '').replace(/zoom=\d/, 'zoom=1')
    const image = await downloadImage(url, fetchImpl)
    if (image) return { image, source: 'google' }
  }

  const googleLimited = Boolean(google?.limited)

  // 4. Open Library by title + author
  const params = new URLSearchParams({ title, limit: '5', fields: 'title,author_name,cover_i' })
  if (book.author) params.set('author', book.author)
  const openLibrary = await fetchJson(`https://openlibrary.org/search.json?${params}`, fetchImpl)
  for (const doc of openLibrary?.docs || []) {
    if (!doc.cover_i || !titleMatches(doc.title, title) || !authorMatches(doc.author_name, book.author)) continue
    const image = await downloadImage(`https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg?default=false`, fetchImpl)
    if (image) return { image, source: 'openlibrary' }
  }

  return googleLimited ? { limited: true } : null
}
