/* global process */
// Shared check for server functions: is this a signed-in reader who is
// allowed to spend AI credits? Uses the same public key the website uses.

import { createClient } from '@supabase/supabase-js'

export function sendError(res, status, message) {
  return res.status(status).json({ error: message })
}

// Returns { user } on success, or { error: { status, message } }.
export async function requireAllowedReader(req, label) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY
  const missing = [!supabaseUrl && 'VITE_SUPABASE_URL', !anonKey && 'VITE_SUPABASE_ANON_KEY', !process.env.ANTHROPIC_API_KEY && 'ANTHROPIC_API_KEY'].filter(Boolean)
  if (missing.length) {
    return { error: { status: 500, message: `The server is missing these Vercel settings: ${missing.join(', ')}. Add them and redeploy.` } }
  }

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (!token) return { error: { status: 401, message: 'Please sign in again.' } }

  const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await authClient.auth.getUser(token)
  if (error || !data?.user) {
    console.error(`${label}: sign-in check failed:`, error?.message)
    return { error: { status: 401, message: `Couldn't confirm your sign-in (${error?.message || 'no user'}). Try signing out and back in.` } }
  }

  const allowed = String(process.env.SOMMELIER_ALLOWED_USER_IDS || '').split(',').map(id => id.trim()).filter(Boolean)
  if (!allowed.includes(data.user.id)) {
    return { error: { status: 403, message: 'The Sommelier AI is not turned on for this account.' } }
  }
  return { user: data.user }
}

// Calls Claude's Messages API and returns the parsed response body.
export async function callClaude(body) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
  })
  const json = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(`The AI request failed (${json?.error?.message || `status ${response.status}`}).`)
  }
  return json
}
