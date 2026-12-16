import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'

// One-time "check my books for this new trope" panel (shown on the Sommelier page until it's done).
const TROPE = 'cowboy / western'
const DONE_KEY = 'bookcellar.tropeCheck.cowboy'
const PRICE = { input: 2, output: 10 } // per million tokens, for the running cost only

function isDone() { try { return localStorage.getItem(DONE_KEY) === 'done' } catch { return false } }

export default function TropeCheck({ onFound }) {
  const [done, setDone] = useState(isDone)
  const [running, setRunning] = useState(false)
  const [checked, setChecked] = useState(0)
  const [total, setTotal] = useState(null)
  const [found, setFound] = useState([])
  const [cost, setCost] = useState(0)
  const [error, setError] = useState('')
  if (done && !running && !found.length) return null

  async function run() {
    setRunning(true)
    setError('')
    let after = null
    try {
      const { data: { session } } = await supabase.auth.getSession()
      for (;;) {
        const response = await fetch('/api/trope-check', {
          method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ trope: TROPE, after }),
        })
        const body = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(body.error || `The check failed (status ${response.status}).`)
        if (body.total) setTotal(body.total)
        setChecked(current => current + (body.checked || 0))
        if (body.found?.length) setFound(current => [...current, ...body.found])
        if (body.usage) setCost(current => current + (body.usage.input_tokens * PRICE.input + body.usage.output_tokens * PRICE.output) / 1_000_000)
        if (body.done) break
        after = body.next
      }
      try { localStorage.setItem(DONE_KEY, 'done') } catch { /* fine */ }
      setDone(true)
      onFound?.()
    } catch (err) {
      setError(`${err.message} Books found so far are kept — press the button again to finish.`)
    } finally {
      setRunning(false)
    }
  }

  return (
    <div style={{ background: T.surface, border: `1px solid ${T.goldBorder}`, borderRadius: '14px', padding: '16px', marginBottom: '20px' }}>
      <h2 style={{ fontFamily: 'Georgia, serif', color: T.goldLight, fontSize: '18px', margin: '0 0 6px' }}>🤠 New trope: cowboy / western</h2>
      {done ? (
        <p style={{ color: T.muted, fontSize: '13px', margin: 0 }}>
          ✓ Done — {found.length} {found.length === 1 ? 'book is' : 'books are'} now tagged cowboy / western{found.length ? `: ${found.slice(0, 12).join(' · ')}${found.length > 12 ? ` and ${found.length - 12} more` : ''}` : '.'}
        </p>
      ) : (
        <>
          <p style={{ color: T.muted, fontSize: '13px', lineHeight: 1.6, margin: '0 0 10px' }}>
            Check your contemporary and small-town romances for cowboys, ranchers and rodeo riders, so this trope works in your picks. One time, about $1.
          </p>
          {(running || checked > 0) && (
            <p style={{ color: T.white, fontSize: '13px', margin: '0 0 10px' }}>
              Checked {checked.toLocaleString()}{total ? ` of about ${total.toLocaleString()}` : ''} · found {found.length} · about ${cost.toFixed(2)}
            </p>
          )}
          <button onClick={run} disabled={running} style={{ padding: '9px 16px', borderRadius: '10px', border: 'none', background: T.teal, color: T.white, fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>
            {running ? 'Checking…' : checked ? 'Continue checking' : 'Check my books'}
          </button>
          {error && <p style={{ color: T.danger, fontSize: '12px', margin: '10px 0 0' }}>{error}</p>}
        </>
      )}
    </div>
  )
}
