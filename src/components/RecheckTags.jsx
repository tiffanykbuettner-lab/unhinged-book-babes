import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'

// One-time "re-check my books with the new tags" panel on the Sommelier page.
// Runs a few lanes side by side; everything saved so far is kept if it stops.
const LANES = 3
const PRICE = { input: 2, output: 10 } // per million tokens, for the running cost only
const STEPS = [
  { scope: 'non_romance', title: 'Step 1 · Your non-romance books', blurb: 'Sci-fi, LitRPG, fantasy, thrillers, mysteries and horror get their real genres and tropes, plus the new vibes.', perBook: 0.004 },
  { scope: 'romance', title: 'Step 2 · Your romances', blurb: 'Keeps their tropes and spice, and adds reading experience and atmosphere (and cowboys 🤠).', perBook: 0.004 },
]

async function post(body) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Please sign in again.')
  const response = await fetch('/api/recheck-tags', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
  })
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(json.error || `The re-check failed (status ${response.status}).`)
  return json
}

export default function RecheckTags({ onUpdated }) {
  const [counts, setCounts] = useState(null)
  const [running, setRunning] = useState(null)
  const [checkedNow, setCheckedNow] = useState(0)
  const [cost, setCost] = useState(0)
  const [recent, setRecent] = useState([])
  const [error, setError] = useState('')

  async function refresh() {
    try { setCounts((await post({ action: 'status' })).counts) } catch (err) { setError(err.message) }
  }
  useEffect(() => {
    let active = true
    post({ action: 'status' })
      .then(body => { if (active) setCounts(body.counts) })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [])

  if (!counts) return null
  const remaining = scope => (counts[scope]?.finished ? 0 : Math.max(0, (counts[scope]?.total || 0) - (counts[scope]?.done || 0)))
  if (!running && STEPS.every(step => remaining(step.scope) === 0)) return null

  async function run(scope) {
    setRunning(scope)
    setError('')
    setCheckedNow(0)
    try {
      await Promise.all(Array.from({ length: LANES }, async (_, slot) => {
        for (;;) {
          const body = await post({ scope, slot, slots: LANES })
          if (body.done) return
          setCheckedNow(current => current + (body.checked || 0))
          if (body.usage) setCost(current => current + (body.usage.input_tokens * PRICE.input + body.usage.output_tokens * PRICE.output) / 1_000_000)
          if (body.results?.length) setRecent(current => [...body.results.map(item => `${item.title} → ${item.genre.join(', ') || '—'}`), ...current].slice(0, 6))
        }
      }))
    } catch (err) {
      setError(`${err.message} Everything re-checked so far is saved — press the button again to carry on.`)
    } finally {
      setRunning(null)
      await refresh()
      onUpdated?.()
    }
  }

  return (
    <div style={{ background: T.surface, border: `1px solid ${T.goldBorder}`, borderRadius: '14px', padding: '16px', marginBottom: '20px' }}>
      <h2 style={{ fontFamily: 'Georgia, serif', color: T.goldLight, fontSize: '18px', margin: '0 0 6px' }}>✨ New tags: re-check your books</h2>
      <p style={{ color: T.muted, fontSize: '13px', lineHeight: 1.6, margin: '0 0 12px' }}>
        The tag list now covers sci-fi, LitRPG, mysteries and thrillers, a "no romance" option, and vibes split into mood, reading experience and atmosphere (wonder / awe included).
        This gives your existing books the new tags once. Books you've fixed with ✎ Edit tags keep your version.
      </p>
      {STEPS.map(step => {
        const left = remaining(step.scope)
        const isRunning = running === step.scope
        return (
          <div key={step.scope} style={{ borderTop: `1px solid ${T.goldBorder}`, padding: '10px 0' }}>
            <div style={{ color: T.white, fontSize: '14px', fontWeight: 'bold' }}>{step.title}</div>
            <div style={{ color: T.muted, fontSize: '12px', margin: '2px 0 8px' }}>{step.blurb}</div>
            {left === 0 && !isRunning ? (
              <div style={{ color: T.tealLight, fontSize: '13px' }}>✓ Done</div>
            ) : (
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button onClick={() => run(step.scope)} disabled={Boolean(running)}
                  style={{ padding: '9px 16px', borderRadius: '10px', border: 'none', background: T.teal, color: T.white, fontWeight: 'bold', cursor: running ? 'default' : 'pointer', fontFamily: 'Georgia, serif', opacity: running && !isRunning ? 0.5 : 1 }}>
                  {isRunning ? 'Re-checking…' : `Re-check ${left.toLocaleString()} books`}
                </button>
                <span style={{ color: T.subtle, fontSize: '12px' }}>
                  {isRunning ? `${checkedNow.toLocaleString()} of about ${left.toLocaleString()} · about $${cost.toFixed(2)} so far` : `about $${Math.max(1, Math.round(left * step.perBook)).toLocaleString()}`}
                </span>
              </div>
            )}
          </div>
        )
      })}
      {running && recent.length > 0 && (
        <ul style={{ color: T.subtle, fontSize: '12px', margin: '8px 0 0', paddingLeft: '18px' }}>
          {recent.map((line, index) => <li key={index}>{line}</li>)}
        </ul>
      )}
      {error && <p style={{ color: T.danger, fontSize: '12px', margin: '10px 0 0' }}>{error}</p>}
    </div>
  )
}
