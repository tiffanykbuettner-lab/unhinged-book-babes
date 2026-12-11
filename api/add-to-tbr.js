/* global process */
// POST /api/add-to-tbr
// Adds one book to your TBR (the same list the Sommelier and tagging use).
//   owned: true  -> also adds it to your Library in the chosen format
//   owned: false -> TBR only; the chosen format is remembered as the
//                   edition you'd like to read
// Reuses the catalog entry if the book is already there, so it never
// creates a duplicate. No AI is called.
//
// Body: { title, author, series?, seriesPosition?, isbn?, cover?, description?,
//         publisher?, year?, owned, format?, status?, discoveryId?, workId? }

import { createClient } from '@supabase/supabase-js'
import { requireAllowedReader, sendError } from './_lib/auth.js'
import { cleanTitle } from './_lib/retag.js'

const FORMATS = ['hardcover', 'paperback', 'ebook', 'audiobook']
const STATUSES = ['want_to_read', 'currently_reading', 'read', 'paused_dnf']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const text = (value, max = 300) => {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return clean || null
}
const key = value => String(value ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// "Flirty Fall Fling (Seasonal Swoon, #1)" -> series "Seasonal Swoon", 1
function seriesFromTitle(title) {
  const match = String(title || '').match(/\(([^()]*?),?\s*#\s*([0-9]+(?:\.[0-9]+)?)[^()]*\)\s*$/)
  return match ? { name: match[1].trim(), position: Number(match[2]) } : null
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendError(res, 405, 'Use POST.')

  const check = await requireAllowedReader(req, 'add-to-tbr')
  if (check.error) return sendError(res, check.error.status, check.error.message)
  const userId = check.user.id

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) return sendError(res, 500, 'The server is missing the SUPABASE_SERVICE_ROLE_KEY Vercel setting.')
  const admin = createClient(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL, serviceKey,
    { auth: { persistSession: false, autoRefreshToken: false } })

  const body = req.body || {}
  const rawTitle = text(body.title)
  const title = rawTitle && cleanTitle(rawTitle)
  if (!title) return sendError(res, 400, 'Enter a title.')
  const author = text(body.author)
  const parsedSeries = seriesFromTitle(rawTitle)
  const seriesName = text(body.series) || parsedSeries?.name || null
  const positionInput = Number(body.seriesPosition)
  const seriesPosition = Number.isFinite(positionInput) && positionInput > 0 ? positionInput : parsedSeries?.position ?? null
  const isbnDigits = String(body.isbn || '').replace(/[^0-9Xx]/g, '')
  const isbn13 = /^[0-9]{13}$/.test(isbnDigits) ? isbnDigits : null
  const isbn10 = /^[0-9]{9}[0-9Xx]$/.test(isbnDigits) ? isbnDigits.toUpperCase() : null
  const cover = /^https:\/\//.test(String(body.cover || '')) ? String(body.cover).slice(0, 1000) : null
  const description = text(body.description, 3000)
  const publisher = text(body.publisher)
  const yearInput = Number(body.year)
  const year = Number.isInteger(yearInput) && yearInput > 1000 && yearInput < 3000 ? yearInput : null
  const owned = body.owned === true
  const format = FORMATS.includes(body.format) ? body.format : null
  const status = STATUSES.includes(body.status) ? body.status : 'want_to_read'
  if (owned && !format) return sendError(res, 400, 'Pick the format you own.')

  try {
    // 1. Use the exact book when the app knows it (e.g. "I bought it" on a TBR card),
    //    otherwise find it in the catalog (same title, ignoring "(...)" endings, same author) or create it
    let exact = null
    if (UUID.test(String(body.workId || ''))) {
      const { data } = await admin.from('works').select('id, title, primary_author, description').eq('id', body.workId).maybeSingle()
      exact = data
    }
    const { data: candidates, error: findError } = exact ? { data: [] } : await admin.from('works')
      .select('id, title, primary_author, description')
      .ilike('title', `${title.replace(/[%_\\]/g, ' ').slice(0, 60)}%`)
      .limit(50)
    if (findError) throw findError
    const match = exact || (candidates || []).find(work =>
      key(cleanTitle(work.title)) === key(title) && (!author || !work.primary_author || key(work.primary_author) === key(author)))

    let workId = match?.id
    let createdWork = false
    if (!workId) {
      const { data: newId, error: idError } = await admin.rpc('bookcellar_work_uuid', { p_title: title, p_author: author })
      if (idError) throw idError
      workId = newId
      const { error: workError } = await admin.from('works').upsert({
        id: workId, title, sort_title: title.toLowerCase(), primary_author: author,
        authors: author ? [author] : [], series_name: seriesName, series_position: seriesPosition,
        description, metadata_source: 'manual',
      }, { onConflict: 'id', ignoreDuplicates: true })
      if (workError) throw workError
      createdWork = true
    } else if (description && !match.description) {
      await admin.from('works').update({ description }).eq('id', workId).is('description', null)
    }

    // 2. Owned: add to your Library (the Library adds the edition and owned copy itself)
    let preferredEdition = null
    let addedToLibrary = false
    if (owned) {
      const { data: libraryRows, error: libError } = await admin.from('books')
        .select('id').eq('owner_id', userId).eq('work_id', workId).limit(1)
      if (libError) throw libError
      if (!libraryRows?.length) {
        const { error: bookError } = await admin.from('books').insert({
          owner_id: userId, work_id: workId, title: rawTitle.replace(/\s*\([^()]*#[^()]*\)\s*$/, '').trim(), author,
          series: seriesName, volume_number: seriesPosition != null ? String(seriesPosition) : null,
          isbn: isbn13 || isbn10, publisher, publication_year: year, format, cover_image_url: cover,
        })
        if (bookError) throw bookError
        addedToLibrary = true
      }
    } else if (format || isbn13 || isbn10 || cover) {
      // 3. Not owned: remember the format / edition you'd like to read
      const { data: edition, error: editionError } = await admin.from('book_editions').insert({
        work_id: workId, isbn13, isbn10, publisher, publication_year: year, format,
        cover_image_url: cover, metadata_source: 'manual',
      }).select('id').single()
      if (editionError) throw editionError
      preferredEdition = edition.id
    }

    // 4. Your TBR
    const { data: existing, error: tbrFindError } = await admin.from('tbr_entries')
      .select('id, status, started_at').eq('user_id', userId).eq('work_id', workId).maybeSingle()
    if (tbrFindError) throw tbrFindError
    // Reading Tracker dates: finished today (the reader's own date, sent by the app) / started today
    const readerToday = /^\d{4}-\d{2}-\d{2}$/.test(String(body.today || '')) ? body.today : new Date().toISOString().slice(0, 10)
    const dates = status === 'read' ? { finished_at: readerToday }
      : status === 'currently_reading' && !existing?.started_at ? { started_at: readerToday } : {}
    if (existing) {
      const changes = { status, ...dates }
      if (preferredEdition) changes.preferred_edition_id = preferredEdition
      const { error } = await admin.from('tbr_entries').update(changes).eq('id', existing.id)
      if (error) throw error
    } else {
      const { error } = await admin.from('tbr_entries').insert({
        user_id: userId, work_id: workId, status, added_via: 'manual', preferred_edition_id: preferredEdition, ...dates,
      })
      if (error) throw error
    }

    // 5. Saved from search earlier? It's on the real TBR now, so remove it from that side list
    if (UUID.test(String(body.discoveryId || ''))) {
      await admin.from('tbr_discoveries').delete().eq('id', body.discoveryId).eq('user_id', userId)
    }

    return res.status(200).json({
      ok: true, workId, title, createdWork, addedToLibrary, alreadyOnTbr: Boolean(existing),
    })
  } catch (err) {
    console.error('add-to-tbr failed:', err?.message || err)
    return sendError(res, 500, `Couldn't add the book (${err?.message || 'unknown error'}).`)
  }
}
