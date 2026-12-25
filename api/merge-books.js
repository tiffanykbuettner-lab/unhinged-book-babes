/* global process */
// POST /api/merge-books  { keepId, dupId }
// "Same book as…": folds one of your books (dupId) into another (keepId).
// Uses the database merge from the duplicate-books update: reading status and dates,
// owned copies, editions, Library link and tags all move to the kept book, and every
// changed row is backed up first (bookcellar_merge_backup). No AI is used.

import { createClient } from '@supabase/supabase-js'
import { requireAllowedReader, sendError } from './_lib/auth.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendError(res, 405, 'Use POST.')
  const check = await requireAllowedReader(req, 'merge-books')
  if (check.error) return sendError(res, check.error.status, check.error.message)
  const admin = createClient(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } })

  const keepId = String(req.body?.keepId || '')
  const dupId = String(req.body?.dupId || '')
  if (!UUID.test(keepId) || !UUID.test(dupId) || keepId === dupId) return sendError(res, 400, 'Pick two different books.')

  try {
    // Both books must be on your lists or in your Library
    const userId = check.user.id
    const mine = async workId => {
      const [{ count: onList }, { count: inLibrary }] = await Promise.all([
        admin.from('tbr_entries').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('work_id', workId),
        admin.from('books').select('id', { count: 'exact', head: true }).eq('owner_id', userId).eq('work_id', workId),
      ])
      return (onList || 0) + (inLibrary || 0) > 0
    }
    if (!(await mine(keepId)) || !(await mine(dupId))) return sendError(res, 403, 'Both books need to be on your lists.')

    const { error } = await admin.rpc('bookcellar_merge_works', { p_dup: dupId, p_keep: keepId })
    if (error) throw error
    return res.status(200).json({ ok: true, keepId })
  } catch (err) {
    console.error('merge-books:', err)
    return sendError(res, 500, `Couldn't merge the books (${err.message || 'unknown error'}).`)
  }
}
