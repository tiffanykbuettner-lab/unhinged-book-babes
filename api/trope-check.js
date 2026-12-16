/* global process */
// POST /api/trope-check  { trope: 'cowboy / western', after: <work id or null> }
// One-time check of your likely books for a newly added trope. Claude reads 40 titles,
// authors and blurbs at a time (no web search) and marks the ones that fit. About $1 for ~900 books.

import { createClient } from '@supabase/supabase-js'
import { requireAllowedReader, sendError, callClaude } from './_lib/auth.js'
import { TAG_VOCABULARY, AI_TAG_SOURCE_ID } from '../src/lib/tagVocabulary.js'

export const config = { maxDuration: 60 }
const MODEL = process.env.SOMMELIER_MODEL || 'claude-sonnet-5-5'
const BATCH = 40
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HINTS = { 'cowboy / western': 'a cowboy, rancher, rodeo rider or ranch hand love interest, or a ranch / small-town Western setting (Montana, Wyoming, Texas ranch country, etc.)' }

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendError(res, 405, 'Use POST.')
  const check = await requireAllowedReader(req, 'trope-check')
  if (check.error) return sendError(res, check.error.status, check.error.message)
  const admin = createClient(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } })

  const trope = String(req.body?.trope || '')
  if (!TAG_VOCABULARY.trope.includes(trope) || !HINTS[trope]) return sendError(res, 400, 'Unknown trope.')
  const after = UUID.test(String(req.body?.after || '')) ? req.body.after : null

  try {
    const { data, error } = await admin.rpc('bookcellar_trope_check_queue', { p_user_id: check.user.id, p_trope: trope, p_after: after, p_limit: BATCH })
    if (error) throw error
    const books = data || []
    if (!books.length) return res.status(200).json({ done: true, checked: 0, found: [] })

    const tool = {
      name: 'mark_matches',
      description: 'List the ref numbers of the books that fit.',
      input_schema: { type: 'object', properties: { refs: { type: 'array', items: { type: 'integer' } } }, required: ['refs'] },
    }
    const list = books.map((book, index) => `ref ${index}: "${book.title}"${book.author ? ` by ${book.author}` : ''}${book.series ? ` (${book.series})` : ''}${book.description ? ` — ${String(book.description).replace(/\s+/g, ' ')}` : ''}`).join('\n')
    const reply = await callClaude({
      model: MODEL, max_tokens: 600,
      system: `You help tag romance books. A book fits the trope "${trope}" when it has ${HINTS[trope]}. Use what you know about each book plus its blurb. Only include books you're reasonably sure about. Always answer by calling mark_matches once (an empty list is fine).`,
      tools: [tool], tool_choice: { type: 'tool', name: 'mark_matches' },
      messages: [{ role: 'user', content: list }],
    })
    const block = (reply.content || []).find(item => item.type === 'tool_use')
    const refs = [...new Set((block?.input?.refs || []).map(Number).filter(ref => Number.isInteger(ref) && ref >= 0 && ref < books.length))]
    if (refs.length) {
      const { error: insertError } = await admin.from('work_metadata_claims').insert(refs.map(ref => ({
        work_id: books[ref].work_id, metadata_key: 'trope', value: trope, source_id: AI_TAG_SOURCE_ID,
        confidence: 'medium', review_status: 'accepted', evidence_note: `trope check: ${trope}`,
      })))
      if (insertError) throw insertError
    }
    return res.status(200).json({
      done: books.length < BATCH, next: books[books.length - 1].work_id, total: Number(books[0].total_count || 0),
      checked: books.length, found: refs.map(ref => books[ref].title), usage: reply.usage || null,
    })
  } catch (err) {
    console.error('trope-check:', err)
    return sendError(res, 500, err.message || 'The trope check failed.')
  }
}
