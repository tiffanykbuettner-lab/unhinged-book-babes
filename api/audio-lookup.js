/* global process */
// POST /api/audio-lookup  { workIds: [...] (up to 4) }
// Looks up audiobook details on the web for books we haven't checked yet and remembers them:
// works.audiobook_status / narrators / audio_checked_at, plus a narration tag.
// About 4¢ a book; each book is only looked up once.

import { createClient } from '@supabase/supabase-js'
import { requireAllowedReader, sendError, callClaude } from './_lib/auth.js'
import { audioTool, AUDIO_TOOL_NAME, AUDIO_PROMPT, buildAudioPrompt, parseAudioResponse } from './_lib/audio.js'
import { AUDIO_TAG_SOURCE_ID } from '../src/lib/tagVocabulary.js'

export const config = { maxDuration: 60 }
const MODEL = process.env.SOMMELIER_MODEL || 'claude-sonnet-5-5'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_BOOKS = 4

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendError(res, 405, 'Use POST.')
  const check = await requireAllowedReader(req, 'audio-lookup')
  if (check.error) return sendError(res, check.error.status, check.error.message)
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) return sendError(res, 500, 'The server is missing the SUPABASE_SERVICE_ROLE_KEY Vercel setting.')
  const admin = createClient(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  const ids = [...new Set((Array.isArray(req.body?.workIds) ? req.body.workIds : []).map(String).filter(id => UUID.test(id)))].slice(0, MAX_BOOKS)
  if (!ids.length) return sendError(res, 400, 'No books to look up.')

  try {
    const { data: works, error } = await admin.from('works')
      .select('id, title, primary_author, series_name, series_position, narrators, audiobook_status, audio_checked_at').in('id', ids)
    if (error) throw error
    const books = (works || []).filter(work => !work.audio_checked_at).map(work => ({
      id: work.id, title: work.title, author: work.primary_author || '', narrators: work.narrators || [],
      series: work.series_name ? `${work.series_name}${work.series_position != null ? ` #${work.series_position}` : ''}` : '',
    }))
    if (!books.length) return res.status(200).json({ results: [], usage: null, searches: 0 })

    const messages = [{ role: 'user', content: buildAudioPrompt(books) }]
    const usage = { input_tokens: 0, output_tokens: 0 }
    let searches = 0
    let reply = null
    for (let round = 0; round < 4; round += 1) {
      reply = await callClaude({
        model: MODEL, max_tokens: 3000, system: AUDIO_PROMPT, messages,
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: books.length * 2 + 1 }, audioTool()],
      })
      usage.input_tokens += reply.usage?.input_tokens || 0
      usage.output_tokens += reply.usage?.output_tokens || 0
      searches += reply.usage?.server_tool_use?.web_search_requests || 0
      if (reply.content?.some(item => item.type === 'tool_use' && item.name === AUDIO_TOOL_NAME)) break
      if (reply.stop_reason !== 'pause_turn') {
        messages.push({ role: 'assistant', content: reply.content }, { role: 'user', content: 'Now call save_audiobook_details with every book.' })
      } else {
        messages.push({ role: 'assistant', content: reply.content })
      }
    }
    const { answers } = parseAudioResponse(reply, books)

    const now = new Date().toISOString()
    const results = []
    for (const [index, book] of books.entries()) {
      const answer = answers.get(index)
      const narrators = answer?.narrators?.length ? answer.narrators : book.narrators
      await admin.from('works').update({
        audiobook_status: answer?.audiobook || (book.narrators.length ? 'available' : null),
        narrators: narrators.length ? narrators : null,
        audio_checked_at: now,
        audio_note: answer?.note || (answer ? null : 'lookup gave no answer'),
      }).eq('id', book.id)
      if (answer?.narration) {
        await admin.from('work_metadata_claims').delete().eq('work_id', book.id).eq('source_id', AUDIO_TAG_SOURCE_ID).eq('metadata_key', 'narration')
        await admin.from('work_metadata_claims').insert({
          work_id: book.id, metadata_key: 'narration', value: answer.narration, source_id: AUDIO_TAG_SOURCE_ID,
          confidence: 'medium', review_status: 'accepted', evidence_note: `web: ${answer.note || 'audiobook lookup'}`.slice(0, 300),
        })
      }
      results.push({ workId: book.id, audiobook: answer?.audiobook || null, narrators, narration: answer?.narration || null })
    }
    return res.status(200).json({ results, usage, searches })
  } catch (err) {
    console.error('audio-lookup:', err)
    return sendError(res, 500, err.message || 'The audiobook lookup failed.')
  }
}
