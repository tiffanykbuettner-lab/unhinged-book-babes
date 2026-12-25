import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'
import { fetchAll } from '../lib/fetchAll'
import { loadBookTags, emptyTags } from '../lib/bookTags'
import { SPICE_LABELS, TAG_VOCABULARY } from '../lib/tagVocabulary'
import { CHIP_GROUPS, chipId, chipLabel, shortlist, toCandidatePayload, tagSummary } from '../lib/sommelierPicks'
import BookTagging from '../components/BookTagging'
import RecheckTags from '../components/RecheckTags'
import TagEditor from '../components/TagEditor'
import { setReadingStatus, daysFromToday } from '../lib/readingStatus'

const panel = {
  background: T.surface,
  border: `1px solid ${T.goldBorder}`,
  borderRadius: '14px',
  padding: '18px',
}

const buttonStyle = {
  padding: '12px 18px',
  borderRadius: '10px',
  border: 'none',
  background: T.teal,
  color: T.white,
  fontWeight: 700,
  cursor: 'pointer',
}

const selectStyle = { width: '100%', padding: '11px', borderRadius: '10px', border: `1px solid ${T.goldBorder}`, background: T.bg, color: T.white }
const labelStyle = { display: 'block', color: T.goldLight, marginBottom: '8px', fontWeight: 600 }

// Claude Sonnet 5.5 list prices per million tokens, for the cost line only.
const PRICE_PER_MILLION = { input: 2, output: 10 }

const formatLabel = format => {
  const value = String(format || '').toLowerCase()
  if (['ebook', 'kindle', 'e-book'].includes(value)) return 'Kindle / ebook'
  if (['audiobook', 'audio', 'audible'].includes(value)) return 'Audible / audiobook'
  if (['hardcover', 'paperback', 'physical'].includes(value)) return 'Physical'
  return value ? value[0].toUpperCase() + value.slice(1) : ''
}

const preferenceFormat = { physical: 'Physical', kindle: 'Kindle / ebook', audible: 'Audible / audiobook' }
const ownershipText = {
  surprise: '', 'owned-first': 'prefers books she already owns', 'unowned-first': 'prefers books she does not own yet',
  'owned-only': 'only books she already owns', 'unowned-only': 'only books she does not own yet',
}
const SEARCH_PRICE = 0.01 // web search, per search
const LOOKUP_CHUNK = 4 // books per audiobook lookup request
const peppers = level => (level === 0 ? 'Closed door' : '🌶️'.repeat(level))

function field(raw, name) {
  const key = Object.keys(raw || {}).find(k => k.toLowerCase() === name.toLowerCase())
  return key ? String(raw[key] ?? '') : ''
}

export default function Sommelier() {
  const [chips, setChips] = useState([])
  const [showAllTropes, setShowAllTropes] = useState(false)
  const [spiceMin, setSpiceMin] = useState(0)
  const [spiceMax, setSpiceMax] = useState(5)
  const [likeQuery, setLikeQuery] = useState('')
  const [likeWorkId, setLikeWorkId] = useState(null)
  const [notes, setNotes] = useState('')
  const [priorityMode, setPriorityMode] = useState('surprise')
  const [preferredFormat, setPreferredFormat] = useState('any')
  const [narration, setNarration] = useState([])
  const [narrator, setNarrator] = useState('')

  const [loading, setLoading] = useState(true)
  const [thinking, setThinking] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [works, setWorks] = useState([])
  const [entries, setEntries] = useState([])
  const [ownedCopies, setOwnedCopies] = useState([])
  const [editions, setEditions] = useState([])
  const [tagsByWork, setTagsByWork] = useState(new Map())
  const [lovedWorkIds, setLovedWorkIds] = useState([])
  const [picks, setPicks] = useState([])
  const [lastCost, setLastCost] = useState(null)
  const [pickDone, setPickDone] = useState({}) // workId -> what you did with that pick
  const [tagEditing, setTagEditing] = useState(null)

  async function loadTags() {
    const { tagsByWork: loaded } = await loadBookTags()
    setTagsByWork(loaded)
  }

  useEffect(() => {
    let active = true

    async function loadCatalog() {
      setLoading(true)
      setError('')
      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser()
        if (authError) throw authError
        if (!user) throw new Error('Please sign in to use your reading catalog.')

        const [worksResult, entriesResult, copiesResult, editionsResult, preferencesResult, ratedResult] = await Promise.all([
          fetchAll(() => supabase.from('works')
            .select('id, title, primary_author, series_name, series_position, description, cover_image_url, audiobook_status, narrators, audio_checked_at')
            .order('title', { ascending: true }).order('id', { ascending: true })),
          fetchAll(() => supabase.from('tbr_entries')
            .select('id, user_id, work_id, status, priority, user_notes, added_via, started_at, finished_at, read_format, read_via, snoozed_until')
            .eq('user_id', user.id).order('id', { ascending: true })),
          fetchAll(() => supabase.from('owned_copies')
            .select('work_id, edition_id').eq('owner_id', user.id).order('id', { ascending: true })),
          fetchAll(() => supabase.from('book_editions')
            .select('id, work_id, format, edition_name, cover_image_url').order('id', { ascending: true })),
          supabase.from('sommelier_preferences')
            .select('preferred_moods, other_preferences, priority_mode, preferred_format')
            .eq('user_id', user.id).maybeSingle(),
          // Your Goodreads reads, to learn what you rated 5 stars
          fetchAll(() => supabase.from('goodreads_import_rows')
            .select('id, raw_row, proposed_work_id')
            .eq('proposed_status', 'read').not('proposed_work_id', 'is', null)
            .order('id', { ascending: true })),
        ])

        for (const result of [worksResult, entriesResult, copiesResult, editionsResult, preferencesResult]) {
          if (result.error) throw result.error
        }

        if (!active) return
        setWorks(worksResult.data || [])
        setEntries(entriesResult.data || [])
        setOwnedCopies(copiesResult.data || [])
        setEditions(editionsResult.data || [])
        setLovedWorkIds([...new Set((ratedResult.data || [])
          // Goodreads exports ratings like "5.0" or "4.5"; 4.5 and up counts as loved
          .filter(row => Number(field(row.raw_row, 'My Rating')) >= 4.5)
          .map(row => row.proposed_work_id))])

        const saved = preferencesResult.data
        if (saved) {
          const savedChips = Array.isArray(saved.preferred_moods) ? saved.preferred_moods.filter(id => String(id).includes(':')) : []
          setChips(savedChips)
          setNotes(saved.other_preferences || '')
          setPriorityMode(saved.priority_mode || 'surprise')
          setPreferredFormat(saved.preferred_format || 'any')
        }

        await loadTags()
      } catch (err) {
        if (active) setError(err.message || 'Could not load your reading catalog.')
      } finally {
        if (active) setLoading(false)
      }
    }

    loadCatalog()
    return () => { active = false }
  }, [])

  const catalog = useMemo(() => {
    const editionsById = new Map(editions.map(edition => [edition.id, edition]))
    const editionsByWork = new Map()
    for (const edition of editions) {
      if (!editionsByWork.has(edition.work_id)) editionsByWork.set(edition.work_id, [])
      editionsByWork.get(edition.work_id).push(edition)
    }
    const ownedByWork = new Map()
    for (const copy of ownedCopies) {
      const edition = editionsById.get(copy.edition_id)
      const workId = copy.work_id || edition?.work_id
      if (!workId) continue
      if (!ownedByWork.has(workId)) ownedByWork.set(workId, [])
      if (edition) ownedByWork.get(workId).push(edition)
    }
    const entriesByWork = new Map(entries.map(entry => [entry.work_id, entry]))

    return works.map(work => {
      const ownedEditions = ownedByWork.get(work.id) || []
      return {
        ...work,
        entry: entriesByWork.get(work.id) || null,
        isOwned: ownedByWork.has(work.id),
        editions: editionsByWork.get(work.id) || [],
        ownedFormats: [...new Set(ownedEditions.map(edition => formatLabel(edition.format)).filter(Boolean))],
        tags: tagsByWork.get(work.id) || null,
        audiobookStatus: work.audiobook_status || null,
        narrators: work.narrators || [],
        audioChecked: Boolean(work.audio_checked_at),
      }
    })
  }, [works, entries, ownedCopies, editions, tagsByWork])

  const wantToReadCount = useMemo(() => catalog.filter(item => item.entry?.status === 'want_to_read').length, [catalog])

  const lovedBooks = useMemo(() => {
    const byId = new Map(catalog.map(item => [item.id, item]))
    return lovedWorkIds.map(id => byId.get(id)).filter(Boolean)
  }, [catalog, lovedWorkIds])

  const lovedTropes = useMemo(() => {
    const counts = new Map()
    for (const book of lovedBooks) for (const trope of book.tags?.trope || []) counts.set(trope, (counts.get(trope) || 0) + 1)
    return counts
  }, [lovedBooks])

  const likeSuggestions = useMemo(() => {
    const term = likeQuery.trim().toLowerCase()
    if (term.length < 2 || likeWorkId) return []
    return catalog
      .filter(item => item.tags && (item.title.toLowerCase().includes(term) || item.primary_author?.toLowerCase().includes(term)))
      .slice(0, 8)
  }, [catalog, likeQuery, likeWorkId])

  const likeBook = likeWorkId ? catalog.find(item => item.id === likeWorkId) : null

  function toggleChip(id) {
    setChips(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]))
  }

  async function savePreferences() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    await supabase.from('sommelier_preferences').upsert({
      user_id: user.id,
      preferred_moods: chips,
      other_preferences: notes.trim() || null,
      priority_mode: priorityMode,
      preferred_format: preferredFormat,
    }, { onConflict: 'user_id' })
  }

  async function findNextRead() {
    setError('')
    setNotice('')
    setPicks([])
    setPickDone({})

    const wantsAudio = preferredFormat === 'audible'
    const audioFilters = { narration: wantsAudio ? narration : [], narrator: wantsAudio ? narrator.trim() : '' }
    const options = {
      chips, spiceMin, spiceMax, likeWorkId, priorityMode,
      preferredFormat: preferenceFormat[preferredFormat] || null,
      lovedTropes, ...audioFilters,
    }
    let { candidates, totalMatching } = shortlist(catalog, options)

    if (!candidates.length) {
      setNotice(chips.length || spiceMin > 0 || spiceMax < 5
        ? 'Nothing on your Want to Read list matches all of that. Try fewer moods or a wider spice range.'
        : 'No books are marked Want to read yet. Add some on My TBR or import from Goodreads.')
      return
    }

    setThinking(true)
    savePreferences().catch(() => {}) // remembering your choices is a bonus; never blocks picks

    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) throw new Error('Please sign in again.')

      // Audiobooks: look up (once, then remembered) whether the top books have an audiobook and who narrates.
      let lookupCost = 0
      if (wantsAudio) {
        const filtering = audioFilters.narration.length || audioFilters.narrator
        const toCheck = candidates.slice(0, 24)
          .filter(({ item }) => !item.audioChecked && (filtering || !item.ownedFormats.includes(preferenceFormat.audible)))
          .map(({ item }) => item.id)
        if (toCheck.length) {
          let done = 0
          setNotice(`🎧 Checking audiobook details for ${toCheck.length} books (first time only)…`)
          const chunks = []
          for (let i = 0; i < toCheck.length; i += LOOKUP_CHUNK) chunks.push(toCheck.slice(i, i + LOOKUP_CHUNK))
          for (let i = 0; i < chunks.length; i += 3) {
            await Promise.all(chunks.slice(i, i + 3).map(async ids => {
              const response = await fetch('/api/audio-lookup', {
                method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
                body: JSON.stringify({ workIds: ids }),
              })
              const body = await response.json().catch(() => ({}))
              if (!response.ok) throw new Error(body.error || `The audiobook lookup failed (status ${response.status}).`)
              if (body.usage) lookupCost += (body.usage.input_tokens * PRICE_PER_MILLION.input + body.usage.output_tokens * PRICE_PER_MILLION.output) / 1_000_000
              lookupCost += (body.searches || 0) * SEARCH_PRICE
              done += ids.length
              setNotice(`🎧 Checking audiobook details… ${done} of ${toCheck.length} (first time only)`)
            }))
          }
          // Pull the fresh details in, then choose again.
          const [{ data: fresh }, { data: claimRows }] = await Promise.all([
            supabase.from('works').select('id, audiobook_status, narrators, audio_checked_at').in('id', toCheck),
            supabase.from('work_metadata_claims').select('work_id, value').eq('metadata_key', 'narration').in('work_id', toCheck),
          ])
          const freshById = new Map((fresh || []).map(row => [row.id, row]))
          const narrationById = new Map()
          for (const row of claimRows || []) narrationById.set(row.work_id, [...(narrationById.get(row.work_id) || []), row.value])
          setWorks(current => current.map(work => (freshById.has(work.id) ? { ...work, ...freshById.get(work.id) } : work)))
          setTagsByWork(current => {
            const next = new Map(current)
            for (const [workId, values] of narrationById) next.set(workId, { ...(next.get(workId) || emptyTags()), narration: values })
            return next
          })
          const patched = catalog.map(item => {
            const row = freshById.get(item.id)
            if (!row) return item
            const values = narrationById.get(item.id)
            return {
              ...item, audiobookStatus: row.audiobook_status, narrators: row.narrators || [], audioChecked: Boolean(row.audio_checked_at),
              tags: values ? { ...(item.tags || emptyTags()), narration: values } : item.tags,
            }
          })
          ;({ candidates, totalMatching } = shortlist(patched, options))
        }
        // If you asked for a narration style or narrator, keep only books we know match (when there are enough).
        if (filtering) {
          const sure = candidates.filter(candidate => !candidate.audioUnknown)
          if (sure.length >= 3) candidates = sure
        }
        if (!candidates.length) {
          setNotice('None of the matching books on your Want to Read list have an audiobook like that (that we know of). Try other narration choices or fewer moods.')
          return
        }
      }

      const request = {
        chips: chips.map(chipLabel),
        spice: spiceMin > 0 || spiceMax < 5 ? `${spiceMin} (${SPICE_LABELS[spiceMin]}) to ${spiceMax} (${SPICE_LABELS[spiceMax]}) on a 0-5 scale` : '',
        likeBook: likeBook ? { title: likeBook.title, author: likeBook.primary_author || '', tags: tagSummary(likeBook.tags) } : null,
        ownership: ownershipText[priorityMode] || '',
        format: preferenceFormat[preferredFormat]
          ? `${priorityMode === 'owned-only' ? 'must be' : 'wants'} ${preferenceFormat[preferredFormat]}${priorityMode === 'owned-only' ? ' that she owns' : ''}` : '',
        narration: wantsAudio && audioFilters.narration.length ? audioFilters.narration.join(' or ') : '',
        narrator: wantsAudio ? audioFilters.narrator : '',
        notes: notes.trim(),
      }
      // Send the 15 loved books most like this request (shared moods/tropes first, then a random mix)
      const chipValues = chips.map(chipLabel)
      const loved = lovedBooks
        .filter(book => book.tags && !book.tags.unsure)
        .map(book => {
          const bookTags = [...book.tags.genre, ...book.tags.trope, ...book.tags.mood, ...book.tags.experience, ...book.tags.atmosphere, ...book.tags.season]
          return { book, score: bookTags.filter(tag => chipValues.includes(tag)).length + Math.random() * 0.5 }
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 15)
        .map(({ book }) => ({ title: book.title, author: book.primary_author || '', tags: tagSummary(book.tags) }))

      const response = await fetch('/api/recommend', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ request, candidates: candidates.map(toCandidatePayload), loved }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `The Sommelier request failed (status ${response.status}).`)

      setPicks(body.picks.map(pick => ({ ...candidates[pick.ref], why: pick.why })))
      if (body.usage) {
        setLastCost(lookupCost + (body.usage.input_tokens * PRICE_PER_MILLION.input + body.usage.output_tokens * PRICE_PER_MILLION.output) / 1_000_000)
      }
      setNotice([
        body.note,
        `Chosen from ${totalMatching.toLocaleString()} matching ${totalMatching === 1 ? 'book' : 'books'} on your Want to Read list.`,
      ].filter(Boolean).join(' '))
    } catch (err) {
      setError(err.message || 'The Sommelier is unavailable right now.')
    } finally {
      setThinking(false)
    }
  }

  return (
    <section style={{ padding: '28px', color: T.white, maxWidth: '1000px', margin: '0 auto' }}>
      <header style={{ marginBottom: '24px' }}>
        <p style={{ color: T.gold, letterSpacing: '0.14em', textTransform: 'uppercase', fontSize: '12px' }}>
          Curated for your next obsession
        </p>
        <h1 style={{ fontFamily: 'Georgia, serif', fontSize: '36px', margin: '8px 0', color: T.white }}>
          Book Sommelier
        </h1>
        <p style={{ color: T.muted, lineHeight: 1.7, maxWidth: '650px' }}>
          Tell me what you're craving and I'll pour you 3–5 picks from your Want to Read list, with why each one fits.
        </p>
        <p style={{ color: T.subtle, fontSize: '13px' }}>
          {loading ? 'Loading your catalog…' : `${wantToReadCount.toLocaleString()} books on your Want to Read list${lovedBooks.length ? ` · learning from ${lovedBooks.length} of your 5-star reads` : ''}`}
        </p>
      </header>

      <BookTagging onTagged={loadTags} />
      <RecheckTags onUpdated={loadTags} />

      {error && <div role="alert" style={{ ...panel, borderColor: '#b45353', color: '#ffb4b4', marginBottom: '16px' }}>{error}</div>}

      <div style={{ ...panel, display: 'grid', gap: '22px', marginBottom: '24px' }}>
        <div>
          <span style={labelStyle}>What are you in the mood for?</span>
          <p style={{ color: T.muted, fontSize: '12px', margin: '-4px 0 10px' }}>Pick as many as you like. Leave empty to be surprised.</p>
          {CHIP_GROUPS.map(group => {
            const values = group.key === 'trope' && !showAllTropes ? group.values.slice(0, 14) : group.values
            return (
              <div key={group.key} style={{ marginBottom: '10px' }}>
                <div style={{ color: T.subtle, fontSize: '11px', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '6px' }}>
                  {group.title}{group.question && <span style={{ textTransform: 'none', letterSpacing: 0, color: T.muted, marginLeft: '6px' }}>· {group.question}</span>}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {values.map(value => {
                    const id = chipId(group.key, value)
                    const on = chips.includes(id)
                    return (
                      <button key={id} type="button" aria-pressed={on} onClick={() => toggleChip(id)} style={{
                        padding: '6px 11px', borderRadius: '999px', cursor: 'pointer', fontSize: '12px',
                        border: `1px solid ${on ? T.gold : T.goldBorder}`,
                        background: on ? T.goldDim : 'transparent',
                        color: on ? T.goldLight : T.muted,
                        fontWeight: on ? 700 : 400,
                      }}>
                        {value}
                      </button>
                    )
                  })}
                  {group.key === 'trope' && (
                    <button type="button" onClick={() => setShowAllTropes(current => !current)} style={{ background: 'none', border: 'none', color: T.tealLight, cursor: 'pointer', fontSize: '12px', textDecoration: 'underline' }}>
                      {showAllTropes ? 'Fewer tropes' : `All ${group.values.length} tropes`}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
          {chips.length > 0 && (
            <button type="button" onClick={() => setChips([])} style={{ background: 'none', border: 'none', padding: 0, color: T.tealLight, cursor: 'pointer', fontSize: '12px', textDecoration: 'underline' }}>
              Clear moods ({chips.length})
            </button>
          )}
        </div>

        <div>
          <span style={labelStyle}>Spice</span>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <select aria-label="Minimum spice" value={spiceMin} onChange={event => { const v = Number(event.target.value); setSpiceMin(v); if (v > spiceMax) setSpiceMax(v) }} style={{ ...selectStyle, width: 'auto' }}>
              {[0, 1, 2, 3, 4, 5].map(level => <option key={level} value={level}>{peppers(level)} {level > 0 ? `· ${SPICE_LABELS[level]}` : ''}</option>)}
            </select>
            <span style={{ color: T.muted }}>to</span>
            <select aria-label="Maximum spice" value={spiceMax} onChange={event => { const v = Number(event.target.value); setSpiceMax(v); if (v < spiceMin) setSpiceMin(v) }} style={{ ...selectStyle, width: 'auto' }}>
              {[0, 1, 2, 3, 4, 5].map(level => <option key={level} value={level}>{peppers(level)} {level > 0 ? `· ${SPICE_LABELS[level]}` : ''}</option>)}
            </select>
          </div>
        </div>

        <div style={{ position: 'relative' }}>
          <label htmlFor="sommelier-like" style={labelStyle}>Something like… <span style={{ color: T.muted, fontWeight: 400 }}>(optional)</span></label>
          {likeBook ? (
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ color: T.white }}>“{likeBook.title}”{likeBook.primary_author ? ` by ${likeBook.primary_author}` : ''}</span>
              <button type="button" onClick={() => { setLikeWorkId(null); setLikeQuery('') }} style={{ background: 'none', border: 'none', color: T.tealLight, cursor: 'pointer', textDecoration: 'underline', fontSize: '12px' }}>change</button>
            </div>
          ) : (
            <input id="sommelier-like" value={likeQuery} onChange={event => setLikeQuery(event.target.value)}
              placeholder="Type a book you loved…" autoComplete="off" style={{ ...selectStyle, boxSizing: 'border-box' }} />
          )}
          {likeSuggestions.length > 0 && (
            <div role="listbox" style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, marginTop: '4px', background: T.surface, border: `1px solid ${T.goldBorder}`, borderRadius: '10px', overflow: 'hidden' }}>
              {likeSuggestions.map(item => (
                <button key={item.id} type="button" role="option" aria-selected="false" onClick={() => { setLikeWorkId(item.id); setLikeQuery(item.title) }} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '9px 12px', background: 'transparent', border: 'none', color: T.white, cursor: 'pointer', fontSize: '13px' }}>
                  {item.title}<span style={{ color: T.muted }}>{item.primary_author ? ` · ${item.primary_author}` : ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
          <div>
            <label htmlFor="sommelier-priority" style={labelStyle}>Owned or not?</label>
            <select id="sommelier-priority" value={priorityMode} onChange={event => setPriorityMode(event.target.value)} style={selectStyle}>
              <option value="surprise">Surprise me — mix owned and unowned</option>
              <option value="owned-first">Prefer books I own</option>
              <option value="unowned-first">Prefer books I don't own yet</option>
              <option value="owned-only">Only books I own</option>
              <option value="unowned-only">Only books I don't own yet</option>
            </select>
          </div>
          <div>
            <label htmlFor="sommelier-format" style={labelStyle}>Format</label>
            <select id="sommelier-format" value={preferredFormat} onChange={event => setPreferredFormat(event.target.value)} style={selectStyle}>
              <option value="any">Any format</option>
              <option value="physical">Physical book</option>
              <option value="kindle">Kindle / ebook</option>
              <option value="audible">Audiobook 🎧</option>
            </select>
          </div>
        </div>

        {preferredFormat === 'audible' && (
          <div>
            <span style={labelStyle}>Narration <span style={{ color: T.muted, fontWeight: 400 }}>(optional)</span></span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
              {TAG_VOCABULARY.narration.map(value => {
                const on = narration.includes(value)
                return (
                  <button key={value} type="button" aria-pressed={on}
                    onClick={() => setNarration(current => (on ? current.filter(item => item !== value) : [...current, value]))}
                    style={{ padding: '6px 11px', borderRadius: '999px', cursor: 'pointer', fontSize: '12px', border: `1px solid ${on ? T.gold : T.goldBorder}`, background: on ? T.goldDim : 'transparent', color: on ? T.goldLight : T.muted, fontWeight: on ? 700 : 400 }}>
                    {value}
                  </button>
                )
              })}
            </div>
            <input value={narrator} onChange={event => setNarrator(event.target.value)} placeholder="Narrator name, e.g. Shane East (optional)"
              aria-label="Narrator name" style={{ ...selectStyle, boxSizing: 'border-box' }} />
            <p style={{ color: T.subtle, fontSize: '11px', margin: '6px 0 0' }}>
              Dual = narrators take turns by chapter · Duet = both voice their characters in the same scenes. The first time, I look up audiobook details for your top matches (about 4¢ a book, remembered after).
            </p>
          </div>
        )}

        <div>
          <label htmlFor="sommelier-notes" style={labelStyle}>Anything else? <span style={{ color: T.muted, fontWeight: 400 }}>(optional)</span></label>
          <textarea id="sommelier-notes" value={notes} onChange={event => setNotes(event.target.value)}
            placeholder="A possessive love interest, short and quick, no cheating…"
            rows={3} style={{ ...selectStyle, boxSizing: 'border-box', resize: 'vertical' }} />
        </div>

        <button type="button" disabled={loading || thinking} onClick={findNextRead}
          style={{ ...buttonStyle, opacity: loading || thinking ? 0.65 : 1 }}>
          {thinking ? 'Pouring your picks…' : 'Find my next read'}
        </button>
      </div>

      {notice && <p role="status" style={{ color: T.muted, lineHeight: 1.7, marginBottom: '20px' }}>{notice}</p>}

      {picks.length > 0 && (
        <section>
          <h2 style={{ fontFamily: 'Georgia, serif', color: T.goldLight, fontSize: '25px', marginBottom: '16px' }}>
            Your next-read shortlist
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '16px' }}>
            {picks.map(({ item, why }) => <PickCard key={item.id} item={item} why={why} done={pickDone[item.id]} onAction={kind => pickAction(kind, item)} onEditTags={() => setTagEditing(item)} />)}
          </div>
          {lastCost != null && (
            <p style={{ color: T.subtle, fontSize: '11px', marginTop: '14px' }}>This recommendation used about ${lastCost.toFixed(3)} of AI.</p>
          )}
        </section>
      )}
      {tagEditing && (
        <TagEditor work={tagEditing} tags={tagsByWork.get(tagEditing.id) || null} onClose={() => setTagEditing(null)}
          onSaved={async () => { await loadTags(); setTagEditing(null) }} />
      )}
    </section>
  )

  // What you did with a pick: start reading, already read, not feeling it (or undo that)
  async function pickAction(kind, item) {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const existing = entries.find(entry => entry.work_id === item.id)
      let saved
      if (kind === 'start' || kind === 'read') {
        saved = await setReadingStatus({ userId: user.id, workId: item.id, status: kind === 'start' ? 'currently_reading' : 'read', existing })
      } else {
        const snoozed_until = kind === 'pass' ? daysFromToday(60) : null
        const { data, error: saveError } = await supabase.from('tbr_entries').update({ snoozed_until }).eq('id', existing.id)
          .select('id, user_id, work_id, status, priority, user_notes, added_via, started_at, finished_at, read_format, read_via, snoozed_until').single()
        if (saveError) throw saveError
        saved = data
      }
      setEntries(current => current.map(entry => (entry.id === saved.id ? { ...entry, ...saved } : entry)))
      setPickDone(current => ({ ...current, [item.id]: kind === 'unpass' ? undefined : kind }))
    } catch (err) {
      setError(err.message || 'Could not save that.')
    }
  }
}

const PICK_DONE = {
  start: '📖 Started today! It\'s on your Tracker under Currently reading.',
  read: '✓ Marked as read today. You can change the date on your Tracker.',
  pass: '👎 Got it. I\'ll leave this one out of your picks for 2 months.',
}

function PickCard({ item, why, done, onAction, onEditTags }) {
  const edition = item.editions.find(candidate => candidate.cover_image_url) || item.editions[0]
  const tags = item.tags
  const chipsShown = tags ? [...tags.genre, ...tags.trope].slice(0, 5) : []
  const chipStyle = { background: 'rgba(190, 153, 88, 0.12)', color: T.goldLight, borderRadius: '6px', padding: '3px 7px', fontSize: '11px' }

  return (
    <article style={{ display: 'flex', flexDirection: 'column', background: T.surface, border: `1px solid ${T.goldBorder}`, borderRadius: '14px', overflow: 'hidden' }}>
      {edition?.cover_image_url || item.cover_image_url
        ? <img src={edition?.cover_image_url || item.cover_image_url} alt={`Cover of ${item.title}`} loading="lazy" style={{ width: '100%', height: '200px', objectFit: 'contain', padding: '12px', boxSizing: 'border-box', background: 'rgba(0,0,0,0.12)' }} />
        : <div aria-hidden="true" style={{ height: '90px', display: 'grid', placeItems: 'center', fontSize: '32px', background: 'rgba(0,0,0,0.12)' }}>📖</div>}
      <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '9px', flex: 1 }}>
        <h3 style={{ fontFamily: 'Georgia, serif', fontSize: '19px', lineHeight: 1.3, margin: 0 }}>{item.title}</h3>
        {item.primary_author && <p style={{ margin: 0, color: T.muted, fontSize: '14px' }}>{item.primary_author}</p>}
        {item.series_name && <p style={{ margin: 0, color: T.subtle, fontSize: '12px' }}>{item.series_name}{item.series_position != null ? ` · Book ${item.series_position}` : ''}</p>}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
          <span style={{ border: `1px solid ${T.goldBorder}`, borderRadius: '999px', padding: '3px 8px', fontSize: '11px', color: T.muted }}>
            {item.isOwned ? `Owned${item.ownedFormats.length ? ` · ${item.ownedFormats.join(', ')}` : ''}` : 'Not owned yet'}
          </span>
          {tags?.spice_level != null && <span style={{ fontSize: '12px', color: T.muted }} title={SPICE_LABELS[tags.spice_level]}>{peppers(tags.spice_level)}</span>}
        </div>

        <p style={{ color: T.white, fontSize: '14px', lineHeight: 1.6, margin: '4px 0' }}>{why}</p>

        {chipsShown.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
            {chipsShown.map(tag => <span key={tag} style={chipStyle}>{tag}</span>)}
          </div>
        )}
        {tags?.content_warning?.length > 0 && (
          <div style={{ fontSize: '12px', color: '#f0c27a', lineHeight: 1.5 }}>⚠ Trigger warnings: {tags.content_warning.join(', ')}</div>
        )}
        {(!tags || tags.unsure) && (
          <div style={{ fontSize: '11px', color: T.subtle }}>Lightly tagged: the AI didn't recognise this book, so its tags come from the description only.</div>
        )}
        <div style={{ marginTop: 'auto', paddingTop: '8px', borderTop: `1px solid ${T.goldBorder}` }}>
          {done ? (
            <div role="status" style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ color: T.goldLight, fontSize: '13px', flex: 1, minWidth: '180px' }}>{PICK_DONE[done]}</span>
              {done === 'pass' && <button onClick={() => onAction('unpass')} style={{ background: 'none', border: 'none', color: T.tealLight, cursor: 'pointer', fontSize: '12px', textDecoration: 'underline' }}>Undo</button>}
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button onClick={() => onAction('start')} style={{ ...pickButton, background: T.teal, color: T.white, border: 'none', fontWeight: 700 }}>📖 Start reading</button>
              <button onClick={() => onAction('read')} style={pickButton}>✓ Already read</button>
              <button onClick={() => onAction('pass')} style={pickButton}>👎 Not feeling it</button>
              <button onClick={onEditTags} style={pickButton}>✎ Tags</button>
            </div>
          )}
        </div>
      </div>
    </article>
  )
}

const pickButton = { padding: '7px 10px', borderRadius: '9px', border: `1px solid ${T.goldBorder}`, background: 'transparent', color: T.goldLight, cursor: 'pointer', fontSize: '12px', fontFamily: 'Georgia, serif' }
