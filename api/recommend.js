/* global process */
// POST /api/recommend
// Server-only. The browser sends a shortlist of candidate books from your TBR
// (already filtered by your mood, spice and preferences) and Claude picks the
// best 3-5, with a short "why" for each. Nothing is saved.

import { requireAllowedReader, sendError, callClaude } from './_lib/auth.js'
import { pickTool, SYSTEM_PROMPT, buildUserPrompt, parsePicks } from './_lib/recommend.js'

export const config = { maxDuration: 60 }

const MODEL = process.env.SOMMELIER_MODEL || 'claude-sonnet-5-5'
const MAX_CANDIDATES = 50

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendError(res, 405, 'Use POST.')

  const { user, error } = await requireAllowedReader(req, 'recommend')
  if (error) return sendError(res, error.status, error.message)

  const request = req.body?.request || {}
  const candidates = Array.isArray(req.body?.candidates) ? req.body.candidates.slice(0, MAX_CANDIDATES) : []
  const loved = Array.isArray(req.body?.loved) ? req.body.loved.slice(0, 15) : []
  if (!candidates.length) return sendError(res, 400, 'No candidate books were sent.')

  try {
    const aiBody = await callClaude({
      model: MODEL,
      max_tokens: 6000,
      system: SYSTEM_PROMPT,
      tools: [pickTool()],
      tool_choice: { type: 'auto' },
      messages: [{ role: 'user', content: buildUserPrompt({ request, candidates, loved }) }],
    })

    const parsed = parsePicks(aiBody, candidates.length)
    if (!parsed || !parsed.picks.length) {
      console.error('recommend: no usable picks; stop_reason =', aiBody.stop_reason, 'user =', user.id)
      return sendError(res, 502, 'The Sommelier couldn\'t settle on picks this time. Please try again.')
    }

    return res.status(200).json({
      picks: parsed.picks,
      note: parsed.note,
      usage: aiBody.usage ? { input_tokens: aiBody.usage.input_tokens, output_tokens: aiBody.usage.output_tokens } : null,
    })
  } catch (err) {
    console.error('recommend:', err.message)
    return sendError(res, 502, `${err.message} Nothing was changed — please try again.`)
  }
}

