// Adds one book to your TBR through the server (see api/add-to-tbr.js).

import { supabase } from './supabase'

export async function addToTbr(payload) {
  const { data: sessionData } = await supabase.auth.getSession()
  const token = sessionData?.session?.access_token
  if (!token) throw new Error('Please sign in again.')
  const response = await fetch('/api/add-to-tbr', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  })
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(json.error || `Adding failed (status ${response.status}).`)
  return json
}
