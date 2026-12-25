// One reading status per book, shared by the Library, My TBR and the Reading Tracker.
// Lives on tbr_entries (status, started_at, finished_at, read_format).
import { supabase } from './supabase.js'

export const READING_STATUSES = [
  { value: 'want_to_read', label: 'Want to read', short: 'Want to read', icon: '🔖' },
  { value: 'currently_reading', label: 'In progress', short: 'Reading', icon: '📖' },
  { value: 'read', label: 'Read', short: 'Read', icon: '✓' },
  { value: 'paused_dnf', label: 'DNF / paused', short: 'DNF', icon: '⏸' },
]
export const STATUS_LABELS = Object.fromEntries(READING_STATUSES.map(item => [item.value, item.label]))

// Today as YYYY-MM-DD in the reader's own time zone.
export function todayISO(now = new Date()) {
  const pad = n => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

// The fields to save when a book moves to a status.
// Read: finished date = the date given, else today. In progress: started today if not already started.
export function statusChanges(status, existing = {}, { finishedAt, readFormat } = {}) {
  const changes = { status }
  if (status === 'read') {
    changes.finished_at = finishedAt || todayISO()
    if (readFormat !== undefined) changes.read_format = readFormat || null
  }
  if (status === 'currently_reading' && !existing.started_at) changes.started_at = todayISO()
  return changes
}

export const ENTRY_FIELDS = 'id, user_id, work_id, status, started_at, finished_at, read_format, read_via, snoozed_until, priority, user_notes, added_via'

// How you're reading a book. Kindle Unlimited, library and borrowed books are not owned.
export const READ_VIA = [
  { value: 'kindle_unlimited', label: 'Kindle Unlimited', icon: '📲', format: 'ebook' },
  { value: 'library', label: 'Library / Libby', icon: '🏛', format: 'ebook' },
  { value: 'audible_plus', label: 'Audible Plus', icon: '🎧', format: 'audiobook' },
  { value: 'borrowed', label: 'Borrowed', icon: '🤝', format: 'paperback' },
  { value: 'owned', label: 'I own it', icon: '📚', format: null },
]
export const READ_VIA_LABELS = Object.fromEntries(READ_VIA.map(item => [item.value, item.label]))

// A date n days from today (YYYY-MM-DD)
export function daysFromToday(n, now = new Date()) {
  const date = new Date(now)
  date.setDate(date.getDate() + n)
  return todayISO(date)
}

// Saves a book's status (adds it to your list if it isn't there yet). Returns the saved entry.
export async function setReadingStatus({ userId, workId, status, existing, finishedAt, readFormat }) {
  const changes = statusChanges(status, existing || {}, { finishedAt, readFormat })
  const query = existing?.id
    ? supabase.from('tbr_entries').update(changes).eq('id', existing.id)
    : supabase.from('tbr_entries').insert({ user_id: userId, work_id: workId, added_via: 'library', ...changes })
  const { data, error } = await query.select(ENTRY_FIELDS).single()
  if (error) throw new Error(`Couldn't save the reading status: ${error.message}`)
  return data
}

// Changes only the finished date (or format) of a book you've read.
export async function setFinishedDate(entryId, finishedAt, extra = {}) {
  const { data, error } = await supabase.from('tbr_entries')
    .update({ finished_at: finishedAt || null, ...extra }).eq('id', entryId).select(ENTRY_FIELDS).single()
  if (error) throw new Error(`Couldn't save the date: ${error.message}`)
  return data
}
