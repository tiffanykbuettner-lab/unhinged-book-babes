// Small helpers for fixing up books: merge a duplicate, remove from your lists,
// "not a duplicate", and spotting likely duplicates in your reading history.

import { supabase } from './supabase'

export async function mergeBooks(keepId, dupId) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Please sign in again.')
  const response = await fetch('/api/merge-books', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ keepId, dupId }),
  })
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(json.error || `Merging failed (status ${response.status}).`)
  return json
}

// Takes the book off your TBR / reading history. Your Library copies are not touched.
export async function removeFromLists(entryId) {
  const { error } = await supabase.from('tbr_entries').delete().eq('id', entryId)
  if (error) throw new Error(`Couldn't remove it: ${error.message}`)
}

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`)

export async function loadNotDuplicates() {
  const { data, error } = await supabase.from('bookcellar_not_duplicates').select('work_a, work_b')
  if (error) return new Set()
  return new Set((data || []).map(row => pairKey(row.work_a, row.work_b)))
}

export async function markNotDuplicate(workA, workB) {
  const [a, b] = workA < workB ? [workA, workB] : [workB, workA]
  const { error } = await supabase.from('bookcellar_not_duplicates').insert({ work_a: a, work_b: b })
  if (error && !/duplicate/i.test(error.message)) throw new Error(`Couldn't save that: ${error.message}`)
}

const norm = value => String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\([^()]*\)\s*$/, '').replace(/[^a-z0-9]+/g, ' ').trim()
const daysApart = (a, b) => Math.abs((new Date(a) - new Date(b)) / 86400000)
// "Zodiac Academy 5" next to the 5th book of the Zodiac Academy series
function seriesNumberMatch(a, b) {
  if (!b.series || b.seriesPosition == null) return false
  const match = norm(a.title).match(/^(.*?)\s+(\d+(?:\.\d+)?)$/)
  return Boolean(match && match[1] === norm(b.series) && Number(match[2]) === Number(b.seriesPosition))
}
function tokenOverlap(a, b) {
  const x = new Set(norm(a).split(' ').filter(word => word.length > 2))
  const y = new Set(norm(b).split(' ').filter(word => word.length > 2))
  if (!x.size || !y.size) return 0
  let shared = 0
  for (const word of x) if (y.has(word)) shared += 1
  return shared / Math.min(x.size, y.size)
}

// reads: [{ workId, title, author, series, seriesPosition, finishedAt }]
// Returns likely duplicate pairs: same title, "Series N" vs the Nth book, or very similar titles
// finished within a few days of each other.
export function findLikelyDuplicates(reads, notDuplicates = new Set()) {
  const pairs = []
  for (let i = 0; i < reads.length; i += 1) {
    for (let j = i + 1; j < reads.length; j += 1) {
      const a = reads[i]
      const b = reads[j]
      if (a.workId === b.workId || notDuplicates.has(pairKey(a.workId, b.workId))) continue
      const close = a.finishedAt && b.finishedAt && daysApart(a.finishedAt, b.finishedAt) <= 3
      const sameTitle = norm(a.title) && norm(a.title) === norm(b.title)
      const authorsClash = a.author && b.author && norm(a.author) !== norm(b.author) &&
        !norm(a.author).includes(norm(b.author)) && !norm(b.author).includes(norm(a.author))
      // "Part 1" vs "Part 2", "Book 3" vs "Book 4": different numbers mean different books
      const numbers = title => (norm(title).match(/\d+/g) || []).join(',')
      const numbersDiffer = numbers(a.title) && numbers(b.title) && numbers(a.title) !== numbers(b.title)
      let reason = null
      if (sameTitle && !authorsClash) reason = 'Same title'
      else if (close && (seriesNumberMatch(a, b) || seriesNumberMatch(b, a))) reason = 'Series number matches'
      else if (close && !authorsClash && !numbersDiffer && tokenOverlap(a.title, b.title) >= 0.8) reason = 'Similar titles, finished days apart'
      if (reason) pairs.push({ a, b, reason, key: pairKey(a.workId, b.workId) })
    }
  }
  return pairs
}

// Which of the two to keep by default: the one with more details (author, series, cover, pages).
export function betterOfPair(a, b) {
  const score = read => (read.author ? 2 : 0) + (read.series ? 1 : 0) + (read.cover ? 1 : 0) + (read.pages ? 1 : 0)
  return score(a) >= score(b) ? a : b
}
