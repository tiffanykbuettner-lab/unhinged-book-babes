/* global process */
// Helpers for giving "lightly tagged" books a second, better look.
// Files in api/_lib are not web addresses.
//
// Lightly tagged = the AI didn't recognise the book (its review note starts with "unsure").
//   "unsure: ..."            first pass, title + author only        -> step 1 ("improve")
//   "unsure (retried): ..."  still unsure after finding descriptions -> step 2 ("websearch", Want to Read only)
//   "unsure (web): ..."      not found on the web either            -> left alone
// Books Tiff has corrected herself are never touched.

import { MY_TAG_SOURCE_ID } from '../../src/lib/tagVocabulary.js'

export const NOTE_PREFIX = { improve: 'unsure:', websearch: 'unsure (retried)' }
export const STILL_UNSURE_PREFIX = { improve: 'unsure (retried)', websearch: 'unsure (web)' }

// Reads every row of a query, 1,000 at a time.
async function readAll(build) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999)
    if (error) throw new Error(error.message)
    rows.push(...(data || []))
    if (!data || data.length < 1000) return rows
  }
}

// Which books are waiting for each step, plus the counts for the screen.
export async function retagPools(admin, userId) {
  const [unsure, edited, wantToRead] = await Promise.all([
    readAll(() => admin.from('work_metadata_coverage').select('work_id, review_note')
      .eq('metadata_key', 'genre').like('review_note', 'unsure%').order('work_id')),
    readAll(() => admin.from('work_metadata_claims').select('work_id')
      .eq('source_id', MY_TAG_SOURCE_ID).order('id')),
    readAll(() => admin.from('tbr_entries').select('work_id')
      .eq('user_id', userId).eq('status', 'want_to_read').order('id')),
  ])
  const editedIds = new Set(edited.map(row => row.work_id))
  const wantIds = new Set(wantToRead.map(row => row.work_id))
  const open = unsure.filter(row => !editedIds.has(row.work_id))
  const startsWith = (row, prefix) => String(row.review_note || '').startsWith(prefix)

  // Want to Read books first in step 1, so step 2 can start sooner.
  const improve = open.filter(row => startsWith(row, NOTE_PREFIX.improve))
    .sort((a, b) => Number(wantIds.has(b.work_id)) - Number(wantIds.has(a.work_id)))
    .map(row => row.work_id)
  const websearch = open.filter(row => startsWith(row, NOTE_PREFIX.websearch) && wantIds.has(row.work_id))
    .map(row => row.work_id)

  return {
    improve, websearch,
    counts: {
      lightly_tagged: open.length,
      improve_waiting: improve.length,
      web_waiting: websearch.length,
      not_found_anywhere: open.filter(row => startsWith(row, STILL_UNSURE_PREFIX.websearch)).length,
    },
  }
}

// Title, author, series, description and ISBN for the chosen books.
export async function loadBooks(admin, workIds) {
  if (!workIds.length) return []
  const [{ data: works, error }, { data: editions }] = await Promise.all([
    admin.from('works').select('id, title, primary_author, series_name, series_position, description').in('id', workIds),
    admin.from('book_editions').select('work_id, isbn13, isbn10').in('work_id', workIds),
  ])
  if (error) throw new Error(error.message)
  const isbnByWork = new Map()
  for (const edition of editions || []) {
    const isbn = edition.isbn13 || edition.isbn10
    if (isbn && !isbnByWork.has(edition.work_id)) isbnByWork.set(edition.work_id, isbn)
  }
  const byId = new Map((works || []).map(work => [work.id, work]))
  return workIds.map(id => byId.get(id)).filter(Boolean).map(work => ({
    work_id: work.id, title: work.title, primary_author: work.primary_author, series_name: work.series_name,
    series_position: work.series_position, description: work.description, isbn: isbnByWork.get(work.id) || null,
  }))
}

// "On Thin Ice (Ice Kings, 1)" -> "On Thin Ice";  "Title: A Novel" -> "Title"
export function cleanTitle(title) {
  return String(title || '')
    .replace(/\s*[([][^)\]]*[)\]]\s*$/, '')
    .replace(/:\s*a novel\s*$/i, '')
    .trim()
}

async function getJson(url, fetchImpl, ms = 6000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    const response = await fetchImpl(url, { signal: controller.signal, headers: { 'user-agent': 'TheBookCellar/1.0 (private reading app)' } })
    if (!response.ok) return { status: response.status, data: null }
    return { status: response.status, data: await response.json() }
  } catch {
    return { status: 0, data: null }
  } finally {
    clearTimeout(timer)
  }
}

const tidy = text => String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2000)
const sameAuthor = (a, b) => {
  const last = name => String(name || '').toLowerCase().replace(/[^a-z ]/g, '').trim().split(/\s+/).pop()
  return !a || !b || last(a) === last(b)
}

// Tries Google Books (by ISBN, then cleaned title + author), then Open Library.
// Returns { description, source } where source is 'google', 'openlibrary' or the reason nothing was found.
export async function findDescription(book, fetchImpl = fetch) {
  const title = cleanTitle(book.title)
  const googleKey = typeof process !== 'undefined' && process.env?.GOOGLE_BOOKS_API_KEY
  const googleQueries = [
    book.isbn && `isbn:${book.isbn}`,
    `intitle:"${title}"${book.primary_author ? ` inauthor:"${book.primary_author}"` : ''}`,
  ].filter(Boolean)

  let googleStatus = 0
  for (const query of googleQueries) {
    const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=5&printType=books${googleKey ? `&key=${googleKey}` : ''}`
    const { status, data } = await getJson(url, fetchImpl)
    googleStatus = status
    const match = (data?.items || []).map(item => item.volumeInfo || {})
      .find(info => (info.description || '').length > 80 && sameAuthor(info.authors?.[0], book.primary_author))
    if (match) return { description: tidy(match.description), source: 'google' }
  }

  const search = await getJson(
    `https://openlibrary.org/search.json?title=${encodeURIComponent(title)}${book.primary_author ? `&author=${encodeURIComponent(book.primary_author)}` : ''}&limit=3&fields=key,title,author_name`,
    fetchImpl)
  for (const doc of search.data?.docs || []) {
    if (!sameAuthor(doc.author_name?.[0], book.primary_author)) continue
    const { data: workData } = await getJson(`https://openlibrary.org${doc.key}.json`, fetchImpl)
    const raw = typeof workData?.description === 'string' ? workData.description : workData?.description?.value
    if ((raw || '').length > 80) return { description: tidy(raw), source: 'openlibrary' }
  }
  return { description: '', source: `none (google ${googleStatus || 'no answer'}, open library ${search.status || 'no answer'})` }
}

// Extra instructions for the web-search step.
export const WEB_SEARCH_PROMPT = `
You have a web_search tool. For EACH book, search once or twice (for example "<title> <author> goodreads" or "<title> <author> romance.io spice") to learn what it is really about.
Prefer Goodreads, romance.io, StoryGraph, Amazon and the author's site. romance.io is the best source for spice level and tropes.
If the search clearly finds this exact book, set knows_book=true and tag it from what you found, including spice.
If you can't find this exact book, set knows_book=false, confidence "low" and spice null. Never guess.
When you've looked up every book, call save_book_tags once with all of them. In each note, say in a few words where the tags came from (e.g. "romance.io + Goodreads").`
