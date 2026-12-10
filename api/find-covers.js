/* global process */
// POST /api/find-covers
// Finds a cover for books in your Library or on your TBR that have no photo.
// Your own photos are never changed: the found cover is saved on the catalog
// book (works.cover_image_url) and only shown when there is no photo.
// Each cover is copied into the app's own "covers" storage (catalog/<work id>.<ext>).
// No AI is used.
//
// Body: { "action": "status" } -> counts only
//       { "action": "find" }   -> look up the next batch, then return counts

import { createClient } from '@supabase/supabase-js'
import { requireAllowedReader, sendError } from './_lib/auth.js'
import { findCover } from './_lib/covers.js'

export const config = { maxDuration: 60 }

const BATCH_SIZE = 10
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

async function readQueue(admin, userId, limit) {
  const { data, error } = await admin.rpc('bookcellar_cover_queue', { p_user_id: userId, p_limit: limit })
  if (error) throw new Error(`Could not read the list of books without covers: ${error.message}.`)
  const rows = data || []
  const first = rows[0] || {}
  return {
    books: rows.filter(row => row.work_id),
    counts: {
      total: Number(first.total_count || 0),
      found: Number(first.found_count || 0),
      missing: Number(first.missing_count || 0),
    },
  }
}

async function saveCover(admin, book, result) {
  const now = new Date().toISOString()
  if (!result) {
    const { error } = await admin.from('works')
      .update({ cover_source: 'none', cover_checked_at: now }).eq('id', book.work_id)
    if (error) throw new Error(`Could not save progress for "${book.title}": ${error.message}`)
    return null
  }

  const extension = EXTENSIONS[result.image.contentType] || 'jpg'
  const path = `catalog/${book.work_id}.${extension}`
  const upload = await admin.storage.from('covers')
    .upload(path, result.image.bytes, { contentType: result.image.contentType, upsert: true, cacheControl: '31536000' })
  if (upload.error) throw new Error(`Could not save the cover for "${book.title}": ${upload.error.message}`)

  const { data } = admin.storage.from('covers').getPublicUrl(path)
  const { error } = await admin.from('works')
    .update({ cover_image_url: data.publicUrl, cover_source: result.source, cover_checked_at: now })
    .eq('id', book.work_id)
  if (error) throw new Error(`Could not save the cover for "${book.title}": ${error.message}`)
  return data.publicUrl
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendError(res, 405, 'Use POST.')

  const check = await requireAllowedReader(req, 'find-covers')
  if (check.error) return sendError(res, check.error.status, check.error.message)
  const userId = check.user.id

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) return sendError(res, 500, 'The server is missing the SUPABASE_SERVICE_ROLE_KEY Vercel setting.')
  const admin = createClient(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL, serviceKey,
    { auth: { persistSession: false, autoRefreshToken: false } })

  const action = req.body?.action || 'status'

  try {
    if (action === 'status') {
      const { counts } = await readQueue(admin, userId, 0)
      return res.status(200).json({ counts })
    }
    if (action !== 'find') return sendError(res, 400, 'Unknown action.')

    const { books } = await readQueue(admin, userId, BATCH_SIZE)
    let limited = false
    const results = await Promise.all(books.map(async book => {
      const found = await findCover(book)
      if (found?.limited) {
        // Google's daily limit: leave this book unchecked so it's tried again tomorrow.
        limited = true
        return { title: book.title, source: null, url: null }
      }
      const url = await saveCover(admin, book, found)
      return { title: book.title, source: found?.source || null, url }
    }))

    const { counts } = await readQueue(admin, userId, 0)
    return res.status(200).json({ counts, results, limited, done: books.length === 0 || limited })
  } catch (err) {
    console.error('find-covers:', err)
    return sendError(res, 500, err.message || 'Something went wrong finding covers.')
  }
}
