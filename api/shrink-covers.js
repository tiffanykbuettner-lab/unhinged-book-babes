/* global process, Buffer */
// POST /api/shrink-covers  { action: 'status' }  -> how many big photos are left
//                          {}                    -> shrink the next few
// One-time tidy-up of the big phone photos in the "covers" storage area.
// For each photo: 1) copy the original into the private "cover-originals" backup area,
// 2) shrink it (turned the right way up, max 700 x 1050, JPEG), 3) save it back under the
// same name, so every link in the app keeps working. Uses no AI.

import { createClient } from '@supabase/supabase-js'
import sharp from 'sharp'
import { requireAllowedReader, sendError } from './_lib/auth.js'

export const config = { maxDuration: 60 }
const BIG = 300000 // bytes; anything bigger gets shrunk
const BATCH = 4
const BACKUP_BUCKET = 'cover-originals'

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendError(res, 405, 'Use POST.')
  const check = await requireAllowedReader(req, 'shrink-covers')
  if (check.error) return sendError(res, check.error.status, check.error.message)
  const admin = createClient(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } })

  try {
    const { data, error } = await admin.rpc('bookcellar_big_covers', { p_min: BIG, p_limit: req.body?.action === 'status' ? 1 : BATCH })
    if (error) throw new Error(`Could not list the photos: ${error.message}`)
    const rows = data || []
    const left = rows.length ? { count: Number(rows[0].total_count), mb: Math.round(Number(rows[0].total_bytes) / 1e6) } : { count: 0, mb: 0 }
    if (req.body?.action === 'status' || !rows.length) return res.status(200).json({ left, done: !rows.length, results: [] })

    const results = []
    for (const row of rows) {
      const name = row.name
      const covers = admin.storage.from('covers')
      // 1. Back up the original (skip if a backup is already there)
      const { error: copyError } = await covers.copy(name, name, { destinationBucket: BACKUP_BUCKET })
      if (copyError && !/exist|duplicate/i.test(copyError.message)) throw new Error(`Backup failed for ${name}: ${copyError.message}`)
      // 2. Shrink
      const { data: blob, error: downloadError } = await covers.download(name)
      if (downloadError) throw new Error(`Couldn't read ${name}: ${downloadError.message}`)
      const original = Buffer.from(await blob.arrayBuffer())
      const isAvatar = name.startsWith('avatar_')
      const smaller = await sharp(original)
        .rotate() // apply the phone's rotation
        .resize({ width: isAvatar ? 512 : 700, height: isAvatar ? 512 : 1050, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 78, mozjpeg: true })
        .toBuffer()
      // 3. Save it back under the same name (only if it really is smaller)
      if (smaller.length < original.length) {
        const { error: uploadError } = await covers.upload(name, smaller, { upsert: true, contentType: 'image/jpeg', cacheControl: '604800' })
        if (uploadError) throw new Error(`Couldn't save ${name}: ${uploadError.message}`)
      }
      results.push({ name, before: original.length, after: Math.min(smaller.length, original.length) })
    }
    return res.status(200).json({ left: { count: Math.max(0, left.count - results.length) }, done: false, results })
  } catch (err) {
    console.error('shrink-covers:', err)
    return sendError(res, 500, err.message || 'Shrinking failed.')
  }
}
