import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'

// "Find covers": looks up a cover for every book in your Library or on your TBR
// that has no photo. Your own photos are never replaced. No AI cost.

const SOURCE_LABELS = { amazon: 'Amazon', google: 'Google Books', openlibrary: 'Open Library' }

async function callCovers(action) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Please sign in again.')
  const response = await fetch('/api/find-covers', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ action }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || `Cover request failed (status ${response.status}).`)
  return body
}

const buttonStyle = {
  padding: '9px 16px', borderRadius: '10px', border: 'none', cursor: 'pointer',
  fontWeight: 700, fontFamily: 'Georgia, serif', fontSize: '13px',
}

export default function FindCovers({ onFound }) {
  const [counts, setCounts] = useState(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [recent, setRecent] = useState([])
  const [foundThisRun, setFoundThisRun] = useState(0)
  const stopRequested = useRef(false)

  useEffect(() => {
    // Quietly hidden if the cover finder isn't available (for example, not turned on for this account).
    callCovers('status').then(body => setCounts(body.counts)).catch(() => setCounts(null))
  }, [])

  async function start() {
    if (running) return
    stopRequested.current = false
    setRunning(true)
    setError('')
    let foundSinceRefresh = 0
    try {
      while (!stopRequested.current) {
        const body = await callCovers('find')
        setCounts(body.counts)
        const found = (body.results || []).filter(result => result.source)
        if (found.length) {
          foundSinceRefresh += found.length
          setFoundThisRun(current => current + found.length)
          setRecent(current => [...found.map(result => `${result.title} · ${SOURCE_LABELS[result.source] || result.source}`), ...current].slice(0, 6))
        }
        // Refresh the shelf now and then so new covers pop in while it runs.
        if (foundSinceRefresh >= 60) { onFound?.(); foundSinceRefresh = 0 }
        if (body.limited) {
          setError("Google Books' free daily limit was reached. Covers found so far are kept — press \"Continue finding covers\" tomorrow to finish the rest.")
          break
        }
        if (body.done) break
      }
    } catch (err) {
      setError(`${err.message} Covers found so far are kept — press "Find covers" again to continue.`)
    } finally {
      setRunning(false)
      onFound?.()
    }
  }

  if (!counts || counts.total === 0) return null
  const checked = counts.found + counts.missing
  const remaining = Math.max(counts.total - checked, 0)
  const percent = counts.total ? Math.round((checked / counts.total) * 100) : 0

  if (remaining === 0 && !running && !error) {
    return (
      <p style={{ color: T.subtle, fontSize: '12px', margin: '0 0 14px', fontFamily: 'Georgia, serif' }}>
        ✓ Covers found for {counts.found.toLocaleString()} books
        {counts.missing > 0 && ` · ${counts.missing.toLocaleString()} couldn't be found anywhere (you can add a photo by tapping the book)`}
      </p>
    )
  }

  return (
    <div style={{ background: T.surface, border: `1px solid ${T.goldBorder}`, borderRadius: '14px', padding: '16px', marginBottom: '18px', fontFamily: 'Georgia, serif' }}>
      <h2 style={{ color: T.goldLight, fontSize: '18px', margin: '0 0 6px' }}>🖼 Find missing covers</h2>
      <p style={{ color: T.muted, fontSize: '13px', lineHeight: 1.6, margin: '0 0 12px' }}>
        {remaining.toLocaleString()} books in your Library and TBR don't have a cover yet. This looks each one up on Amazon,
        Google Books and Open Library. Your own photos are never replaced. Free — keep this page open while it runs.
      </p>

      <div style={{ height: '8px', borderRadius: '6px', background: 'rgba(255,255,255,0.08)', overflow: 'hidden', marginBottom: '8px' }}>
        <div style={{ width: `${percent}%`, height: '100%', background: T.teal, transition: 'width 0.4s' }} />
      </div>
      <p style={{ color: T.white, fontSize: '13px', margin: '0 0 12px' }}>
        {checked.toLocaleString()} of {counts.total.toLocaleString()} checked · {counts.found.toLocaleString()} covers found
        {running && foundThisRun > 0 && <span style={{ color: T.muted }}> ({foundThisRun} just now)</span>}
      </p>

      {running ? (
        <button onClick={() => { stopRequested.current = true }} style={{ ...buttonStyle, background: 'rgba(255,255,255,0.1)', color: T.white }}>
          Stop after this batch
        </button>
      ) : (
        <button onClick={start} style={{ ...buttonStyle, background: T.teal, color: T.white }}>
          {checked > 0 ? 'Continue finding covers' : 'Find covers'}
        </button>
      )}

      {error && <p style={{ color: T.danger, fontSize: '12px', margin: '10px 0 0' }}>{error}</p>}
      {recent.length > 0 && (
        <ul style={{ color: T.subtle, fontSize: '12px', margin: '10px 0 0', paddingLeft: '18px', lineHeight: 1.6 }}>
          {recent.map((line, index) => <li key={`${line}-${index}`}>{line}</li>)}
        </ul>
      )}
    </div>
  )
}
