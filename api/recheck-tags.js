/* global process */
// POST /api/recheck-tags  { scope: 'non_romance' | 'romance', slot: 0, slots: 3 }   (or { action: 'status' })
// One-time re-check of existing books with the bigger tag list (sci-fi, LitRPG, mystery and
// thriller tags, and the mood / reading experience / atmosphere split). Claude sees each book's
// current tags and keeps what still fits, so nothing it knew before is lost.
// Your own corrections still win for any tag type you've edited.

import { createClient } from '@supabase/supabase-js'
import { requireAllowedReader, sendError, callClaude } from './_lib/auth.js'
import { tagTool, TAG_TOOL_NAME, SYSTEM_PROMPT, buildUserPrompt, parseTagResponse } from './_lib/tagging.js'
import { AI_TAG_SOURCE_ID, MY_TAG_SOURCE_ID, NO_TAGS_MARKER } from '../src/lib/tagVocabulary.js'

export const config = { maxDuration: 60 }
const MODEL = process.env.SOMMELIER_MODEL || 'claude-sonnet-5-5'
const BATCH = 6
// Books tagged on or after this moment already use the new list.
export const RECHECK_SINCE = '2026-12-21T00:00:00Z'
const SCOPES = ['non_romance', 'romance']
const KEYS = ['genre', 'trope', 'mood', 'experience', 'atmosphere', 'season', 'content_warning', 'spice_level']

async function queue(admin, userId, scope, slot, slots, limit) {
  const { data, error } = await admin.rpc('bookcellar_recheck_queue', {
    p_user_id: userId, p_scope: scope, p_since: RECHECK_SINCE, p_slot: slot, p_slots: slots, p_limit: limit,
  })
  if (error) throw new Error(`Could not read the re-check list: ${error.message}`)
  return data || []
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendError(res, 405, 'Use POST.')
  const check = await requireAllowedReader(req, 'recheck-tags')
  if (check.error) return sendError(res, check.error.status, check.error.message)
  const admin = createClient(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } })
  const userId = check.user.id

  try {
    if (req.body?.action === 'status') {
      const counts = {}
      for (const scope of SCOPES) {
        const rows = await queue(admin, userId, scope, 0, 1, 1)
        counts[scope] = rows.length ? { total: Number(rows[0].total_count), done: Number(rows[0].done_count) } : { total: null, done: null, finished: true }
      }
      return res.status(200).json({ counts })
    }

    const scope = SCOPES.includes(req.body?.scope) ? req.body.scope : 'non_romance'
    const slots = Math.min(Math.max(Number(req.body?.slots) || 1, 1), 4)
    const slot = Math.min(Math.max(Number(req.body?.slot) || 0, 0), slots - 1)
    const books = await queue(admin, userId, scope, slot, slots, BATCH)
    if (!books.length) return res.status(200).json({ done: true, checked: 0, results: [] })

    // Current tags (the AI's and yours) and the last review note for each book
    const ids = books.map(book => book.work_id)
    const [{ data: claims, error: claimError }, { data: notes, error: noteError }] = await Promise.all([
      admin.from('work_metadata_claims').select('work_id, metadata_key, value, source_id')
        .in('work_id', ids).in('metadata_key', KEYS).in('source_id', [AI_TAG_SOURCE_ID, MY_TAG_SOURCE_ID]),
      admin.from('work_metadata_coverage').select('work_id, review_note').in('work_id', ids).eq('metadata_key', 'genre'),
    ])
    if (claimError) throw claimError
    if (noteError) throw noteError
    const noteById = new Map((notes || []).map(row => [row.work_id, String(row.review_note || '')]))
    const current = new Map()
    const aiSpice = new Map()
    for (const row of claims || []) {
      if (row.value === NO_TAGS_MARKER) continue
      if (row.metadata_key === 'spice_level') {
        if (row.source_id === AI_TAG_SOURCE_ID) aiSpice.set(row.work_id, row.value)
      }
      if (!current.has(row.work_id)) current.set(row.work_id, {})
      const byKey = current.get(row.work_id)
      byKey[row.metadata_key] = [...new Set([...(byKey[row.metadata_key] || []), row.value])]
    }
    for (const book of books) {
      book.primary_author = book.author
      book.series_name = book.series
      const byKey = current.get(book.work_id)
      book.current_tags = byKey ? Object.entries(byKey).map(([key, values]) => `${key}: ${values.join(', ')}`).join('; ') : ''
    }

    const reply = await callClaude({
      model: MODEL, max_tokens: 6000, system: SYSTEM_PROMPT,
      // Like tag-books: the model may not allow forcing a tool, so the prompt asks for it and a plain answer is rejected below.
      tools: [tagTool()], tool_choice: { type: 'auto' },
      messages: [{ role: 'user', content: buildUserPrompt(books) }],
    })
    const usedForm = (reply.content || []).some(item => item.type === 'tool_use' && item.name === TAG_TOOL_NAME)
    if (!usedForm) throw new Error('The AI answered without filling in the tag form. Nothing was saved — press the button again to retry.')

    const results = parseTagResponse(reply, books)
    for (const result of results) {
      const id = result.book.work_id
      const previous = noteById.get(id) || ''
      if (!result.knows) {
        // Not recognised: keep the earlier spice, and don't mark a book unsure that wasn't before.
        if (result.tags.spice_level == null && aiSpice.has(id)) result.tags.spice_level = aiSpice.get(id)
        if (previous && !previous.startsWith('unsure')) {
          result.confidence = 'medium'
          result.note = `re-checked (kept earlier tags): ${previous}`.slice(0, 300)
        } else if (previous.startsWith('unsure')) {
          result.note = previous
        }
      } else {
        result.note = `re-checked: ${result.note}`.slice(0, 300)
      }
      const { error } = await admin.rpc('sommelier_save_tags', {
        p_work_id: id, p_tags: result.tags, p_confidence: result.confidence, p_note: result.note,
      })
      if (error) throw new Error(`Could not save tags for "${result.book.title}": ${error.message}`)
    }

    return res.status(200).json({
      done: false, checked: books.length,
      total: Number(books[0].total_count || 0),
      results: results.map(result => ({ title: result.book.title, genre: result.tags.genre })),
      usage: reply.usage || null,
    })
  } catch (err) {
    console.error('recheck-tags:', err)
    return sendError(res, 500, err.message || 'The re-check failed.')
  }
}
