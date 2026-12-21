/* global process */
// POST /api/save-tags
// Saves YOUR version of one book's tags ("My corrections" source). Your
// version replaces the AI's tags for that book everywhere in the app.
// No AI is called, so this costs nothing.
//
// Body: { "workId": "...", "tags": { genre:[], trope:[], mood:[], experience:[], atmosphere:[], season:[], content_warning:[], narration:[], spice_level: 0-5 | null } }
//   or: { "workId": "...", "reset": true }   -> delete your version, go back to the AI's tags
//   add "partial": true to save only the tag types you filled in (used when adding a book);
//   the other types are left for the AI.

import { createClient } from '@supabase/supabase-js'
import { requireAllowedReader, sendError } from './_lib/auth.js'
import { TAG_VOCABULARY, MY_TAG_SOURCE_ID, NO_TAGS_MARKER, LIST_TAG_KEYS } from '../src/lib/tagVocabulary.js'

const LIST_KEYS = LIST_TAG_KEYS
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Keeps only tags from the fixed list, so typos can't sneak in.
function cleanTags(raw) {
  const tags = {}
  for (const key of LIST_KEYS) {
    const allowed = new Set(TAG_VOCABULARY[key])
    const values = Array.isArray(raw?.[key]) ? raw[key] : []
    tags[key] = [...new Set(values.map(value => String(value).trim()).filter(value => allowed.has(value)))]
  }
  const spice = raw?.spice_level
  tags.spice_level = Number.isInteger(spice) && spice >= 0 && spice <= 5 ? spice : null
  return tags
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendError(res, 405, 'Use POST.')

  const check = await requireAllowedReader(req, 'save-tags')
  if (check.error) return sendError(res, check.error.status, check.error.message)

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) return sendError(res, 500, 'The server is missing the SUPABASE_SERVICE_ROLE_KEY Vercel setting.')
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  const workId = String(req.body?.workId || '')
  if (!UUID.test(workId)) return sendError(res, 400, 'Missing or invalid book id.')

  try {
    const partial = req.body?.partial === true && !req.body?.reset
    const tags = cleanTags(req.body?.tags)
    const filledKeys = [...LIST_KEYS.filter(key => tags[key].length), ...(tags.spice_level == null ? [] : ['spice_level'])]
    if (partial && !filledKeys.length) return res.status(200).json({ ok: true, tags, skipped: true })

    // Start fresh: remove your previous version of this book's tags (partial: only the types being saved).
    let deleteQuery = admin.from('work_metadata_claims').delete().eq('work_id', workId).eq('source_id', MY_TAG_SOURCE_ID)
    if (partial) deleteQuery = deleteQuery.in('metadata_key', filledKeys)
    const { error: deleteError } = await deleteQuery
    if (deleteError) throw deleteError

    if (req.body?.reset) return res.status(200).json({ ok: true, reset: true })

    const base = {
      work_id: workId, source_id: MY_TAG_SOURCE_ID, confidence: 'high', review_status: 'accepted',
      created_by: check.user.id, evidence_note: 'Corrected by Tiff in The Book Cellar',
    }
    const rows = []
    for (const key of LIST_KEYS) {
      if (partial && !tags[key].length) continue
      // An empty list is saved as a marker, so "no tropes" stays "no tropes"
      // instead of the AI's tropes coming back.
      // Narration is optional info (most books have no audiobook details yet), so an empty narration list saves nothing.
      const values = tags[key].length ? tags[key] : key === 'narration' ? [] : [NO_TAGS_MARKER]
      for (const value of values) rows.push({ ...base, metadata_key: key, value })
    }
    if (!partial || tags.spice_level != null) {
      rows.push({ ...base, metadata_key: 'spice_level', value: tags.spice_level == null ? NO_TAGS_MARKER : String(tags.spice_level) })
    }

    const { error: insertError } = await admin.from('work_metadata_claims').insert(rows)
    if (insertError) throw insertError
    return res.status(200).json({ ok: true, tags })
  } catch (err) {
    console.error('save-tags failed:', err?.message || err)
    return sendError(res, 500, `Couldn't save the tags (${err?.message || 'unknown error'}).`)
  }
}
