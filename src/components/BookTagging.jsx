import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'

// Claude Sonnet 5.5 list prices per million tokens (input / output), used only for the running estimate.
const PRICE_PER_MILLION = { input: 2, output: 10 }

const panel = {
  background: T.surface,
  border: `1px solid ${T.goldBorder}`,
  borderRadius: '14px',
  padding: '18px',
  marginBottom: '24px',
}

const buttonStyle = {
  padding: '10px 16px',
  borderRadius: '10px',
  border: 'none',
  background: T.teal,
  color: T.white,
  fontWeight: 700,
  cursor: 'pointer',
}

// Each web search is billed at $10 per 1,000 searches, on top of tokens.
const PRICE_PER_SEARCH = 0.01

async function callTagging(action) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Please sign in again.')

  const response = await fetch('/api/tag-books', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ action }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || `Tagging request failed (status ${response.status}).`)
  return body
}

export default function BookTagging({ onTagged }) {
  const [counts, setCounts] = useState(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [recent, setRecent] = useState([])
  const [usage, setUsage] = useState({ input: 0, output: 0 })
  const stopRequested = useRef(false)

  useEffect(() => {
    callTagging('status')
      .then(body => setCounts(body.counts))
      .catch(err => setError(err.message))
  }, [])

  async function startTagging() {
    if (running) return
    stopRequested.current = false
    setRunning(true)
    setError('')

    try {
      while (!stopRequested.current) {
        const body = await callTagging('tag')
        setCounts(body.counts)
        if (body.usage) {
          setUsage(current => ({
            input: current.input + (body.usage.input_tokens || 0),
            output: current.output + (body.usage.output_tokens || 0),
          }))
        }
        if (body.tagged?.length) {
          setRecent(current => [...body.tagged.map(item => item.title + (item.knows ? '' : ' (unsure)')), ...current].slice(0, 8))
          onTagged?.()
        }
        if (body.done || !body.tagged?.length || body.counts.tagged >= body.counts.total) break
      }
    } catch (err) {
      setError(`${err.message} Tags saved so far are kept — you can press "Tag my books" again to continue.`)
    } finally {
      setRunning(false)
    }
  }

  const remaining = counts ? Math.max(counts.total - counts.tagged, 0) : 0
  const percent = counts?.total ? Math.round((counts.tagged / counts.total) * 100) : 0
  const cost = (usage.input * PRICE_PER_MILLION.input + usage.output * PRICE_PER_MILLION.output) / 1_000_000

  // Once everything is tagged, show the quiet line plus the "second look" panel.
  if (counts && remaining === 0 && !running && !error) {
    return (
      <>
        <p style={{ color: T.subtle, fontSize: '12px', margin: '0 0 12px' }}>
          ✓ All {counts.total.toLocaleString()} books are tagged. New books show up here to tag when you add them.
        </p>
        <SecondLook onTagged={onTagged} />
      </>
    )
  }

  return (
    <div style={panel}>
      <h2 style={{ fontFamily: 'Georgia, serif', color: T.goldLight, fontSize: '21px', margin: '0 0 6px' }}>
        Teach the Sommelier your books
      </h2>
      <p style={{ color: T.muted, fontSize: '13px', lineHeight: 1.6, margin: '0 0 14px' }}>
        Each book gets genre, tropes, mood, reading experience, atmosphere, season, spice level and trigger warnings, so recommendations can match what you're craving.
        TBR books are tagged first. You can stop any time and continue later.
      </p>

      {counts && (
        <>
          <div style={{ color: T.white, fontWeight: 700, marginBottom: '8px' }}>
            {counts.tagged.toLocaleString()} of {counts.total.toLocaleString()} books tagged
            {counts.unsure > 0 && (
              <span style={{ color: T.muted, fontWeight: 400, fontSize: '13px' }}>
                {' '}· {counts.unsure.toLocaleString()} the AI wasn't sure about
              </span>
            )}
          </div>
          <div style={{ background: T.bg, borderRadius: '8px', overflow: 'hidden', height: '8px', marginBottom: '14px' }}>
            <div style={{ width: `${percent}%`, height: '100%', background: T.teal, transition: 'width 0.3s' }} />
          </div>
        </>
      )}

      {error && <p role="alert" style={{ color: '#ffb4b4', fontSize: '13px', lineHeight: 1.6 }}>{error}</p>}

      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
        {!running ? (
          <button type="button" onClick={startTagging} disabled={!counts || remaining === 0}
            style={{ ...buttonStyle, opacity: !counts || remaining === 0 ? 0.55 : 1 }}>
            {remaining === 0 && counts ? 'All books tagged' : `Tag my books (${remaining.toLocaleString()} to go)`}
          </button>
        ) : (
          <button type="button" onClick={() => { stopRequested.current = true }}
            style={{ ...buttonStyle, background: T.surface, color: T.goldLight, border: `1px solid ${T.goldBorder}` }}>
            Stop after this batch
          </button>
        )}
        {running && <span style={{ color: T.tealLight, fontSize: '13px' }}>Tagging… (about 5 books every 15–30 seconds)</span>}
        {cost > 0 && (
          <span style={{ color: T.muted, fontSize: '12px' }}>
            This session: ~${cost.toFixed(2)} in AI usage ({(usage.input + usage.output).toLocaleString()} tokens)
          </span>
        )}
      </div>

      {recent.length > 0 && (
        <p style={{ color: T.muted, fontSize: '12px', lineHeight: 1.6, margin: '12px 0 0' }}>
          Just tagged: {recent.join(' · ')}
        </p>
      )}
    </div>
  )
}

// A second, better look at books the AI wasn't sure about.
//   Step 1: find each book's description (Google Books / Open Library) and tag it again. Cheap.
//   Step 2: for Want to Read books still unsure, let the AI look them up on the web. ~5¢ a book.
function SecondLook({ onTagged }) {
  const [retag, setRetag] = useState(null)
  const [running, setRunning] = useState(null) // 'improve' | 'websearch' | null
  const [error, setError] = useState('')
  const [recent, setRecent] = useState([])
  const [spent, setSpent] = useState({ input: 0, output: 0, searches: 0 })
  const [processed, setProcessed] = useState(0)
  const stopRequested = useRef(false)

  useEffect(() => {
    callTagging('status').then(body => setRetag(body.retag)).catch(err => setError(err.message))
  }, [])

  async function run(mode, limit) {
    if (running) return
    stopRequested.current = false
    setRunning(mode)
    setError('')
    setProcessed(0)
    let done = 0
    try {
      while (!stopRequested.current && (!limit || done < limit)) {
        const body = await callTagging(mode)
        setRetag(body.retag)
        if (body.usage) {
          setSpent(current => ({
            input: current.input + (body.usage.input_tokens || 0),
            output: current.output + (body.usage.output_tokens || 0),
            searches: current.searches + (body.usage.web_searches || 0),
          }))
        }
        if (!body.tagged?.length) break
        done += body.tagged.length
        setProcessed(done)
        setRecent(current => [...body.tagged, ...current].slice(0, 12))
        onTagged?.()
        if (body.done) break
      }
    } catch (err) {
      setError(`${err.message} Everything finished so far is saved.`)
    } finally {
      setRunning(null)
    }
  }

  if (!retag || retag.lightly_tagged === 0) {
    return error ? <p role="alert" style={{ color: '#ffb4b4', fontSize: '13px' }}>{error}</p> : null
  }

  const cost = (spent.input * PRICE_PER_MILLION.input + spent.output * PRICE_PER_MILLION.output) / 1_000_000 + spent.searches * PRICE_PER_SEARCH
  const secondary = { ...buttonStyle, background: T.surface, color: T.goldLight, border: `1px solid ${T.goldBorder}`, fontWeight: 600 }
  const disabled = Boolean(running)

  return (
    <div style={panel}>
      <h2 style={{ fontFamily: 'Georgia, serif', color: T.goldLight, fontSize: '19px', margin: '0 0 6px' }}>
        Give lightly tagged books a second look
      </h2>
      <p style={{ color: T.muted, fontSize: '13px', lineHeight: 1.6, margin: '0 0 14px' }}>
        {retag.lightly_tagged.toLocaleString()} books were tagged from just their title, so their tags are thin and most have no spice level.
        Books you've fixed with ✎ Edit tags are never changed.
      </p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div>
          <div style={{ color: T.white, fontWeight: 700, fontSize: '14px' }}>
            Step 1 · Find descriptions and re-tag <span style={{ color: T.muted, fontWeight: 400 }}>({retag.improve_waiting.toLocaleString()} waiting · about ½¢ a book)</span>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
            <button type="button" disabled={disabled || !retag.improve_waiting} onClick={() => run('improve', 10)} style={{ ...secondary, opacity: disabled || !retag.improve_waiting ? 0.5 : 1 }}>Try 10 first</button>
            <button type="button" disabled={disabled || !retag.improve_waiting} onClick={() => run('improve')} style={{ ...buttonStyle, opacity: disabled || !retag.improve_waiting ? 0.5 : 1 }}>Do all {retag.improve_waiting.toLocaleString()}</button>
          </div>
        </div>

        <div>
          <div style={{ color: T.white, fontWeight: 700, fontSize: '14px' }}>
            Step 2 · Look up on the web <span style={{ color: T.muted, fontWeight: 400 }}>({retag.web_waiting.toLocaleString()} Want to Read books still unsure · about 5¢ a book)</span>
          </div>
          <div style={{ color: T.muted, fontSize: '12px', marginTop: '2px' }}>Checks Goodreads, romance.io and similar sites for real tropes and spice. Best after step 1.</div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
            <button type="button" disabled={disabled || !retag.web_waiting} onClick={() => run('websearch', 4)} style={{ ...secondary, opacity: disabled || !retag.web_waiting ? 0.5 : 1 }}>Try 4 first</button>
            <button type="button" disabled={disabled || !retag.web_waiting} onClick={() => run('websearch')} style={{ ...buttonStyle, opacity: disabled || !retag.web_waiting ? 0.5 : 1 }}>Do all {retag.web_waiting.toLocaleString()}</button>
          </div>
        </div>
      </div>

      {error && <p role="alert" style={{ color: '#ffb4b4', fontSize: '13px', lineHeight: 1.6 }}>{error}</p>}

      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginTop: '14px' }}>
        {running && (
          <>
            <button type="button" onClick={() => { stopRequested.current = true }} style={secondary}>Stop after this batch</button>
            <span style={{ color: T.tealLight, fontSize: '13px' }}>
              {running === 'websearch' ? 'Looking books up on the web… (about 2 books every 30–60 seconds)' : 'Finding descriptions and re-tagging… (5 books every 20–40 seconds)'}
              {processed ? ` · ${processed} done` : ''}
            </span>
          </>
        )}
        {cost > 0 && (
          <span style={{ color: T.muted, fontSize: '12px' }}>
            This session: ~${cost.toFixed(2)}{spent.searches ? ` (${spent.searches} web searches)` : ''}
          </span>
        )}
      </div>

      {recent.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '14px 0 0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {recent.map((item, index) => (
            <li key={`${item.title}-${index}`} style={{ fontSize: '12px', lineHeight: 1.5, color: T.subtle }}>
              <span style={{ color: item.knows ? T.success : T.muted }}>{item.knows ? '✓' : '·'}</span>{' '}
              <strong style={{ color: T.white }}>{item.title}</strong>
              {item.knows
                ? <> — {[...item.tags.genre, ...item.tags.trope.slice(0, 3)].join(', ')}{item.tags.spice_level != null ? ` · spice ${item.tags.spice_level}` : ''}</>
                : <> — still unsure</>}
              {item.description && <span style={{ color: T.muted }}> · description: {item.description}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
