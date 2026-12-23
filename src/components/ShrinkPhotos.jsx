import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'

// One-time "shrink my uploaded photos" panel (shown on the Profile page while big photos remain).
async function post(body) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Please sign in again.')
  const response = await fetch('/api/shrink-covers', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
  })
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(json.error || `Shrinking failed (status ${response.status}).`)
  return json
}

const mb = bytes => (bytes / 1e6).toFixed(1)

export default function ShrinkPhotos() {
  const [left, setLeft] = useState(null)
  const [running, setRunning] = useState(false)
  const [done, setDone] = useState(0)
  const [saved, setSaved] = useState({ before: 0, after: 0 })
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    post({ action: 'status' })
      .then(body => { if (active) setLeft(body.left) })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [])

  if (!left || (left.count === 0 && !done)) return null

  async function run() {
    setRunning(true)
    setError('')
    try {
      for (;;) {
        const body = await post({})
        if (body.done) { setLeft({ count: 0, mb: 0 }); break }
        setDone(current => current + body.results.length)
        setSaved(current => body.results.reduce((sum, item) => ({ before: sum.before + item.before, after: sum.after + item.after }), current))
        setLeft(current => ({ ...current, count: body.left.count }))
      }
    } catch (err) {
      setError(`${err.message} Everything shrunk so far is saved — press the button again to carry on.`)
    } finally {
      setRunning(false)
    }
  }

  return (
    <div style={{ background: T.surface, border: `1px solid ${T.goldBorder}`, borderRadius: '14px', padding: '16px', margin: '0 0 20px' }}>
      <h2 style={{ fontFamily: 'Georgia, serif', color: T.goldLight, fontSize: '18px', margin: '0 0 6px' }}>🗜️ Shrink your uploaded photos</h2>
      {left.count === 0 ? (
        <p style={{ color: T.muted, fontSize: '13px', margin: 0 }}>
          ✓ Done — {done} photos went from {mb(saved.before)} MB to {mb(saved.after)} MB. The originals are backed up in the private "cover-originals" storage area.
        </p>
      ) : (
        <>
          <p style={{ color: T.muted, fontSize: '13px', lineHeight: 1.6, margin: '0 0 10px' }}>
            {left.count.toLocaleString()} cover and profile photos are full-size phone pictures{left.mb ? ` (${left.mb.toLocaleString()} MB)` : ''}. Shrinking them to cover size (~100 KB each) keeps the app well inside Supabase's free data limit. They'll look the same, and each original is backed up first.
          </p>
          {(running || done > 0) && (
            <p style={{ color: T.white, fontSize: '13px', margin: '0 0 10px' }}>
              Shrunk {done} · {mb(saved.before)} MB → {mb(saved.after)} MB · {left.count} to go
            </p>
          )}
          <button onClick={run} disabled={running} style={{ padding: '9px 16px', borderRadius: '10px', border: 'none', background: T.teal, color: T.white, fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>
            {running ? 'Shrinking…' : done ? 'Continue' : 'Shrink my photos'}
          </button>
          {error && <p style={{ color: T.danger, fontSize: '12px', margin: '10px 0 0' }}>{error}</p>}
        </>
      )}
    </div>
  )
}
