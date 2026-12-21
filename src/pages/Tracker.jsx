import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'
import { fetchAll } from '../lib/fetchAll'
import { loadBookTags, emptyTags } from '../lib/bookTags'
import TagEditor from '../components/TagEditor'
import { ENTRY_FIELDS, setFinishedDate, setReadingStatus, todayISO, READING_STATUSES } from '../lib/readingStatus'
import { MONTHS, shelvesForYear, yearStats, yearsWithReads, streaks, badges } from '../lib/readingStats'

// Spines get a colour from the title, so a book always looks the same on the shelf.
const SPINE_COLORS = [
  ['#7a2e3b', '#f3e3c3'], ['#b08d57', '#2a1a10'], ['#2f5d62', '#f1e6cf'], ['#4b3a62', '#f0e2c8'],
  ['#8c5a3c', '#fbeed6'], ['#1f3a5f', '#efe0c4'], ['#5f6b3a', '#f6ecd4'], ['#c9b79c', '#3a2418'], ['#9c3d54', '#fde9d9'],
]
function hash(text) {
  let h = 0
  for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h
}
const FORMAT_NAMES = { hardcover: 'Hardcover', paperback: 'Paperback', ebook: 'Ebook', audiobook: 'Audiobook', other: 'Other', unknown: 'Not recorded' }
const formatDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) }

const card = { background: T.surface, border: `1px solid ${T.goldBorder}`, borderRadius: '14px', padding: '16px' }
const h2 = { fontFamily: 'Georgia, serif', color: T.goldLight, fontSize: '19px', margin: '0 0 12px' }

export default function Tracker() {
  const [user, setUser] = useState(null)
  const [entries, setEntries] = useState([])
  const [works, setWorks] = useState(new Map())
  const [covers, setCovers] = useState(new Map())
  const [tagsByWork, setTagsByWork] = useState(new Map())
  const [goals, setGoals] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const today = todayISO()
  const thisYear = Number(today.slice(0, 4))
  const [year, setYear] = useState(thisYear)
  const [openRead, setOpenRead] = useState(null)
  const [editingGoal, setEditingGoal] = useState(false)
  const [tagEditing, setTagEditing] = useState(null)

  useEffect(() => {
    async function load() {
      try {
        const { data: { user: signedIn } } = await supabase.auth.getUser()
        setUser(signedIn)
        const [entryResult, workResult, editionResult, goalResult] = await Promise.all([
          fetchAll(() => supabase.from('tbr_entries').select(ENTRY_FIELDS).eq('user_id', signedIn.id).eq('status', 'read').order('id', { ascending: true })),
          fetchAll(() => supabase.from('works').select('id, title, primary_author, series_name, series_position, page_count, cover_image_url').order('id', { ascending: true })),
          fetchAll(() => supabase.from('book_editions').select('id, work_id, cover_image_url').not('cover_image_url', 'is', null).order('id', { ascending: true })),
          supabase.from('reading_goals').select('year, goal').eq('user_id', signedIn.id),
        ])
        for (const result of [entryResult, workResult, editionResult, goalResult]) if (result.error) throw result.error
        setEntries(entryResult.data || [])
        setWorks(new Map((workResult.data || []).map(work => [work.id, work])))
        const coverMap = new Map()
        for (const edition of editionResult.data || []) if (!coverMap.has(edition.work_id)) coverMap.set(edition.work_id, edition.cover_image_url)
        setCovers(coverMap)
        setGoals(Object.fromEntries((goalResult.data || []).map(row => [row.year, row.goal])))
        const { tagsByWork: tags } = await loadBookTags()
        setTagsByWork(tags)
      } catch (err) {
        setError(err?.message || 'Could not load your reading history.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  const reads = useMemo(() => entries.filter(entry => entry.finished_at).map(entry => {
    const work = works.get(entry.work_id) || {}
    return {
      entryId: entry.id, workId: entry.work_id, title: work.title || 'Untitled', author: work.primary_author || '',
      series: work.series_name || '', seriesPosition: work.series_position, pages: work.page_count || 0,
      finishedAt: entry.finished_at, format: entry.read_format || null,
      cover: covers.get(entry.work_id) || work.cover_image_url || null, tags: tagsByWork.get(entry.work_id) || null,
    }
  }), [entries, works, covers, tagsByWork])
  const undated = useMemo(() => entries.filter(entry => !entry.finished_at).map(entry => ({ entry, work: works.get(entry.work_id) || {} }))
    .sort((a, b) => (a.work.title || '').localeCompare(b.work.title || '')), [entries, works])

  const years = useMemo(() => yearsWithReads(reads, thisYear), [reads, thisYear])
  const shelves = useMemo(() => shelvesForYear(reads, year), [reads, year])
  const stats = useMemo(() => yearStats(reads, year, { goal: goals[year] || null, today }), [reads, year, goals, today])
  const streakInfo = useMemo(() => streaks(reads, today), [reads, today])
  const badgeList = useMemo(() => badges(reads, { goals, today }), [reads, goals, today])

  async function saveGoal(value) {
    const goal = Number(value)
    if (!Number.isFinite(goal) || goal < 1) return
    const { error: saveError } = await supabase.from('reading_goals').upsert({ user_id: user.id, year, goal }, { onConflict: 'user_id,year' })
    if (saveError) { alert(`Couldn't save your goal: ${saveError.message}`); return }
    setGoals(current => ({ ...current, [year]: goal }))
    setEditingGoal(false)
  }

  async function updateDate(entryId, date) {
    try {
      const saved = await setFinishedDate(entryId, date)
      setEntries(current => current.map(entry => (entry.id === saved.id ? saved : entry)))
      setOpenRead(current => (current && current.entryId === saved.id ? { ...current, finishedAt: saved.finished_at } : current))
    } catch (err) { alert(err.message) }
  }

  async function updateFormat(entryId, format) {
    const { data, error: saveError } = await supabase.from('tbr_entries').update({ read_format: format || null }).eq('id', entryId).select(ENTRY_FIELDS).single()
    if (saveError) { alert(saveError.message); return }
    setEntries(current => current.map(entry => (entry.id === data.id ? data : entry)))
    setOpenRead(current => (current ? { ...current, format: data.read_format } : current))
  }

  async function moveOffShelf(read, status) {
    try {
      const existing = entries.find(entry => entry.id === read.entryId)
      await setReadingStatus({ userId: user.id, workId: read.workId, status, existing })
      setEntries(current => current.filter(entry => entry.id !== read.entryId))
      setOpenRead(null)
    } catch (err) { alert(err.message) }
  }

  if (loading) return <p style={{ color: T.muted, textAlign: 'center', marginTop: '60px', fontFamily: 'Georgia, serif' }}>Dusting off your shelves…</p>
  if (error) return <p style={{ color: T.danger, padding: '24px', fontFamily: 'Georgia, serif' }}>{error}</p>

  return (
    <div style={{ fontFamily: 'Georgia, serif', background: T.bg, minHeight: '100vh' }}>
      <div style={{ background: T.header, padding: '24px 20px 16px' }}>
        <h1 style={{ color: T.white, margin: 0, fontSize: '24px' }}>📊 Reading Tracker</h1>
        <p style={{ color: T.tealLight, margin: '4px 0 14px', fontSize: '13px' }}>
          {reads.length.toLocaleString()} books on your shelves{undated.length ? ` · ${undated.length.toLocaleString()} read without a date` : ''}
        </p>
        <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
          {years.map(option => (
            <button key={option} onClick={() => setYear(option)} style={{ padding: '6px 14px', borderRadius: '20px', border: 'none', cursor: 'pointer', fontFamily: 'Georgia, serif', fontSize: '13px', fontWeight: 'bold', flexShrink: 0,
              background: option === year ? T.teal : 'rgba(255,255,255,0.08)', color: option === year ? T.white : T.muted }}>{option}</button>
          ))}
        </div>
      </div>

      <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '1100px' }}>
        <GoalAndNumbers stats={stats} year={year} isThisYear={year === thisYear} editing={editingGoal} onEdit={() => setEditingGoal(true)} onCancel={() => setEditingGoal(false)} onSave={saveGoal} />

        <section aria-label={`${year} bookcase`}>
          <Bookcase shelves={shelves} onOpen={setOpenRead} />
        </section>

        <ReadingMix stats={stats} />

        <section style={card}>
          <h2 style={h2}>🔥 Streaks</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
            <Stat label="Months in a row" value={streakInfo.monthly.current} note={`Longest: ${streakInfo.monthly.longest}`} />
            <Stat label="Weeks in a row" value={streakInfo.weekly.current} note={`Longest: ${streakInfo.weekly.longest}`} />
          </div>
          <p style={{ color: T.subtle, fontSize: '12px', margin: '10px 0 0' }}>A streak keeps going as long as you finish at least one book each month (or week).</p>
        </section>

        <Badges list={badgeList} />

        {undated.length > 0 && <UndatedPile items={undated} onDate={updateDate} />}
      </div>

      {openRead && <SpineDetail read={openRead} onClose={() => setOpenRead(null)} onDate={date => updateDate(openRead.entryId, date)}
        onFormat={format => updateFormat(openRead.entryId, format)} onUnread={status => moveOffShelf(openRead, status)}
        onEditTags={() => setTagEditing({ work: { id: openRead.workId, title: openRead.title, primary_author: openRead.author }, tags: openRead.tags })} />}
      {tagEditing && (
        <TagEditor work={tagEditing.work} tags={tagEditing.tags} onClose={() => setTagEditing(null)}
          onSaved={async saved => {
            const workId = tagEditing.work.id
            if (saved) {
              const updated = { ...emptyTags(), ...saved, edited: true }
              setTagsByWork(current => new Map(current).set(workId, updated))
              setOpenRead(current => (current && current.workId === workId ? { ...current, tags: updated } : current))
            } else {
              const { tagsByWork: reloaded } = await loadBookTags()
              setTagsByWork(reloaded)
              setOpenRead(current => (current && current.workId === workId ? { ...current, tags: reloaded.get(workId) || null } : current))
            }
            setTagEditing(null)
          }} />
      )}
    </div>
  )
}

function Stat({ label, value, note }) {
  return (
    <div style={{ background: T.card, borderRadius: '12px', padding: '12px', border: `1px solid ${T.tealBorder}` }}>
      <div style={{ color: T.white, fontSize: '22px', fontWeight: 'bold' }}>{value}</div>
      <div style={{ color: T.tealLight, fontSize: '12px' }}>{label}</div>
      {note && <div style={{ color: T.subtle, fontSize: '11px', marginTop: '2px' }}>{note}</div>}
    </div>
  )
}

function GoalRing({ pace }) {
  const radius = 46
  const circumference = 2 * Math.PI * radius
  const done = pace ? pace.percent / 100 : 0
  return (
    <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label={pace ? `${pace.done} of ${pace.goal} books` : 'No goal set'}>
      <circle cx="60" cy="60" r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="12" />
      <circle cx="60" cy="60" r={radius} fill="none" stroke={pace?.met ? '#7bc6a4' : T.gold} strokeWidth="12" strokeLinecap="round"
        strokeDasharray={`${circumference * done} ${circumference}`} transform="rotate(-90 60 60)" />
      <text x="60" y="58" textAnchor="middle" fill={T.white} fontSize="22" fontWeight="bold" fontFamily="Georgia, serif">{pace ? pace.done : '—'}</text>
      <text x="60" y="76" textAnchor="middle" fill={T.muted} fontSize="11" fontFamily="Georgia, serif">{pace ? `of ${pace.goal}` : 'no goal'}</text>
    </svg>
  )
}

function GoalAndNumbers({ stats, year, isThisYear, editing, onEdit, onCancel, onSave }) {
  const [draft, setDraft] = useState(stats.pace?.goal || '')
  const pace = stats.pace
  let paceText = 'Set a goal to see your progress.'
  if (pace) {
    if (pace.met) paceText = `🎉 Goal reached${pace.done > pace.goal ? ` — ${pace.done - pace.goal} past it` : ''}!`
    else if (!isThisYear) paceText = `Finished ${pace.done} of ${pace.goal}.`
    else if (pace.difference >= 0) paceText = `${pace.difference === 0 ? 'Right on pace' : `${pace.difference} ${pace.difference === 1 ? 'book' : 'books'} ahead of pace`} · ${pace.goal - pace.done} to go`
    else paceText = `${-pace.difference} behind pace · ${pace.goal - pace.done} to go`
  }
  return (
    <section style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: '18px', alignItems: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: '260px' }}>
        <GoalRing pace={pace} />
        <div>
          <h2 style={{ ...h2, margin: '0 0 4px' }}>{year} reading goal</h2>
          <p style={{ color: T.white, margin: '0 0 8px', fontSize: '14px' }}>{paceText}</p>
          {editing ? (
            <form onSubmit={e => { e.preventDefault(); onSave(draft) }} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <input type="number" min="1" value={draft} onChange={e => setDraft(e.target.value)} aria-label="Books goal" autoFocus
                style={{ width: '80px', padding: '6px 8px', borderRadius: '8px', border: `1px solid ${T.tealBorder}`, background: T.card, color: T.white, fontFamily: 'Georgia, serif' }} />
              <button type="submit" style={{ padding: '6px 12px', borderRadius: '8px', border: 'none', background: T.teal, color: T.white, fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>Save</button>
              <button type="button" onClick={onCancel} style={{ padding: '6px 10px', borderRadius: '8px', border: `1px solid ${T.tealBorder}`, background: 'transparent', color: T.muted, cursor: 'pointer', fontFamily: 'Georgia, serif' }}>Cancel</button>
            </form>
          ) : (
            <button onClick={() => { setDraft(pace?.goal || ''); onEdit() }} style={{ padding: '5px 12px', borderRadius: '8px', border: `1px solid ${T.goldBorder}`, background: T.goldDim, color: T.goldLight, cursor: 'pointer', fontSize: '12px', fontFamily: 'Georgia, serif' }}>
              {pace ? '✎ Change goal' : '+ Set a goal'}
            </button>
          )}
        </div>
      </div>
      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '10px', minWidth: '260px' }}>
        <Stat label="Books read" value={stats.books.toLocaleString()} />
        <Stat label="Pages read" value={stats.pages ? stats.pages.toLocaleString() : '—'} note={stats.books ? `${stats.booksWithPages} of ${stats.books} books have page counts` : null} />
        <Stat label="Books a month" value={stats.averagePerMonth} />
        <Stat label="Best month" value={stats.bestMonth ? stats.bestMonth.count : '—'} note={stats.bestMonth?.name} />
        <Stat label="Average length" value={stats.averagePages ? `${stats.averagePages} pp` : '—'} />
        <Stat label="Longest book" value={stats.longest ? `${stats.longest.pages} pp` : '—'} note={stats.longest?.title} />
      </div>
    </section>
  )
}

function Spine({ read, onOpen }) {
  const [bg, fg] = SPINE_COLORS[hash(read.title) % SPINE_COLORS.length]
  const pages = read.pages || 320
  const height = Math.max(100, Math.min(150, 96 + pages / 12))
  const width = Math.max(20, Math.min(36, 16 + pages / 35))
  return (
    <button onClick={() => onOpen(read)} title={`${read.title}${read.author ? ` — ${read.author}` : ''}`}
      style={{ flexShrink: 0, width: `${width}px`, height: `${height}px`, background: `linear-gradient(90deg, rgba(0,0,0,0.25), transparent 25%, transparent 75%, rgba(0,0,0,0.3)), ${bg}`,
        color: fg, border: 'none', borderRadius: '3px 3px 1px 1px', padding: '6px 0', cursor: 'pointer', position: 'relative',
        boxShadow: 'inset 0 6px 0 rgba(255,255,255,0.12), inset 0 -6px 0 rgba(0,0,0,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <span style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', fontSize: width > 26 ? '11px' : '10px', fontFamily: 'Georgia, serif', fontWeight: 'bold',
        lineHeight: 1, maxHeight: `${height - 14}px`, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{read.title}</span>
      {read.format === 'audiobook' && <span aria-hidden="true" style={{ position: 'absolute', bottom: '2px', fontSize: '8px' }}>🎧</span>}
    </button>
  )
}

function Bookcase({ shelves, onOpen }) {
  const wood = 'linear-gradient(180deg, #6b4428, #4a2d19)'
  return (
    <div style={{ background: 'linear-gradient(180deg, #3a2314, #2a170c)', border: '10px solid #5a3820', borderRadius: '12px', padding: '6px 10px', boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}>
      {shelves.map(shelf => (
        <div key={shelf.month}>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '10px', minHeight: '158px', padding: '8px 4px 0' }}>
            <div style={{ width: '44px', flexShrink: 0, alignSelf: 'center', textAlign: 'center' }}>
              <div style={{ color: '#e9cf9c', fontSize: '12px', fontWeight: 'bold', letterSpacing: '0.08em' }}>{MONTHS[shelf.month].slice(0, 3).toUpperCase()}</div>
              <div style={{ color: '#b89a6e', fontSize: '11px' }}>{shelf.books.length}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '2px', overflowX: 'auto', flex: 1, paddingBottom: '0', minHeight: '150px' }}>
              {shelf.books.length === 0
                ? <span style={{ color: '#8a6b4a', fontSize: '12px', fontStyle: 'italic', alignSelf: 'center' }}>Waiting for a book…</span>
                : shelf.books.map(read => <Spine key={read.entryId} read={read} onOpen={onOpen} />)}
            </div>
          </div>
          <div style={{ height: '12px', background: wood, borderRadius: '2px', boxShadow: '0 5px 8px rgba(0,0,0,0.45)', marginBottom: '6px' }} />
        </div>
      ))}
    </div>
  )
}

function Bars({ items, total }) {
  if (!items.length) return <p style={{ color: T.subtle, fontSize: '12px', margin: 0 }}>Nothing yet.</p>
  const max = Math.max(...items.map(item => item.count))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {items.map(item => (
        <div key={item.label} style={{ display: 'grid', gridTemplateColumns: 'minmax(80px, 1.2fr) 2fr auto', gap: '8px', alignItems: 'center', fontSize: '12px' }}>
          <span style={{ color: T.white, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textTransform: 'capitalize' }}>{FORMAT_NAMES[item.label] || item.label}</span>
          <div style={{ height: '8px', borderRadius: '4px', background: 'rgba(255,255,255,0.08)' }}>
            <div style={{ width: `${(item.count / max) * 100}%`, height: '100%', borderRadius: '4px', background: T.teal }} />
          </div>
          <span style={{ color: T.muted }}>{item.count}{total ? ` · ${Math.round((item.count / total) * 100)}%` : ''}</span>
        </div>
      ))}
    </div>
  )
}

function ReadingMix({ stats }) {
  const max = Math.max(1, ...stats.perMonth)
  return (
    <section style={card}>
      <h2 style={h2}>📚 {stats.year} reading mix</h2>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '4px', height: '90px', marginBottom: '4px' }} aria-label="Books per month">
        {stats.perMonth.map((count, index) => (
          <div key={index} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
            <span style={{ color: T.muted, fontSize: '10px' }}>{count || ''}</span>
            <div style={{ width: '100%', height: `${(count / max) * 64}px`, minHeight: count ? '3px' : 0, borderRadius: '3px 3px 0 0', background: T.gold }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: '4px', marginBottom: '16px' }}>
        {MONTHS.map(name => <span key={name} style={{ flex: 1, textAlign: 'center', color: T.subtle, fontSize: '10px' }}>{name[0]}</span>)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '18px' }}>
        <div><h3 style={{ color: T.tealLight, fontSize: '14px', margin: '0 0 8px' }}>Formats</h3><Bars items={stats.formats} total={stats.books} /></div>
        <div><h3 style={{ color: T.tealLight, fontSize: '14px', margin: '0 0 8px' }}>Genres</h3><Bars items={stats.genres} /></div>
        <div><h3 style={{ color: T.tealLight, fontSize: '14px', margin: '0 0 8px' }}>Moods</h3><Bars items={stats.moods} /></div>
        <div><h3 style={{ color: T.tealLight, fontSize: '14px', margin: '0 0 8px' }}>Reading experience</h3><Bars items={stats.experiences} /></div>
        <div><h3 style={{ color: T.tealLight, fontSize: '14px', margin: '0 0 8px' }}>Atmosphere</h3><Bars items={stats.atmospheres} /></div>
        <div>
          <h3 style={{ color: T.tealLight, fontSize: '14px', margin: '0 0 8px' }}>Spice {stats.averageSpice !== null && <span style={{ color: T.muted, fontWeight: 'normal' }}>· average {stats.averageSpice} 🌶️</span>}</h3>
          <Bars items={stats.spiceCounts.map((count, level) => ({ label: `${level} ${'🌶️'.repeat(level) || '(none)'}`, count })).filter(item => item.count)} />
        </div>
        <div><h3 style={{ color: T.tealLight, fontSize: '14px', margin: '0 0 8px' }}>Top authors</h3><Bars items={stats.authors} /></div>
        <div><h3 style={{ color: T.tealLight, fontSize: '14px', margin: '0 0 8px' }}>Top series</h3><Bars items={stats.series} /></div>
      </div>
    </section>
  )
}

function Badges({ list }) {
  const earned = list.filter(item => item.earnedAt).sort((a, b) => b.earnedAt.localeCompare(a.earnedAt))
  const locked = list.filter(item => !item.earnedAt)
  const tile = (item, isEarned) => (
    <div key={item.id} title={item.description} style={{ background: T.card, borderRadius: '12px', padding: '12px', textAlign: 'center', border: `1px solid ${isEarned ? T.goldBorder : T.tealBorder}`, opacity: isEarned ? 1 : 0.55 }}>
      <div style={{ fontSize: '28px', filter: isEarned ? 'none' : 'grayscale(1)' }}>{item.icon}</div>
      <div style={{ color: isEarned ? T.goldLight : T.muted, fontWeight: 'bold', fontSize: '13px', marginTop: '4px' }}>{item.name}</div>
      <div style={{ color: T.subtle, fontSize: '11px', marginTop: '2px' }}>{isEarned ? formatDate(item.earnedAt) : item.progress}</div>
    </div>
  )
  return (
    <section style={card}>
      <h2 style={h2}>🏅 Badges <span style={{ color: T.muted, fontSize: '13px', fontWeight: 'normal' }}>· {earned.length} of {list.length} earned</span></h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '10px' }}>
        {earned.map(item => tile(item, true))}
        {locked.map(item => tile(item, false))}
      </div>
    </section>
  )
}

function UndatedPile({ items, onDate }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(40)
  const q = search.trim().toLowerCase()
  const shown = items.filter(({ work }) => !q || [work.title, work.primary_author].some(value => value?.toLowerCase().includes(q)))
  return (
    <section style={card}>
      <button onClick={() => setOpen(value => !value)} aria-expanded={open} style={{ ...h2, margin: 0, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}>
        📦 Read, date not set ({items.length.toLocaleString()}) {open ? '▴' : '▾'}
      </button>
      {open && (
        <>
          <p style={{ color: T.subtle, fontSize: '12px', margin: '8px 0 10px' }}>Add the date you finished a book and it moves onto that month's shelf.</p>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search this pile…"
            style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '10px', border: `1px solid ${T.tealBorder}`, background: T.card, color: T.white, fontFamily: 'Georgia, serif', marginBottom: '10px' }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {shown.slice(0, limit).map(({ entry, work }) => (
              <div key={entry.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '8px 10px', background: T.card, borderRadius: '10px' }}>
                <div style={{ flex: 1, minWidth: '160px' }}>
                  <div style={{ color: T.white, fontSize: '13px', fontWeight: 'bold' }}>{work.title || 'Untitled'}</div>
                  <div style={{ color: T.tealLight, fontSize: '11px' }}>{work.primary_author}</div>
                </div>
                <input type="date" aria-label={`Date you finished ${work.title}`} onChange={e => e.target.value && onDate(entry.id, e.target.value)}
                  style={{ padding: '4px 8px', borderRadius: '8px', border: `1px solid ${T.tealBorder}`, background: T.surface, color: T.white, fontFamily: 'Georgia, serif', colorScheme: 'dark' }} />
              </div>
            ))}
          </div>
          {shown.length > limit && <button onClick={() => setLimit(value => value + 40)} style={{ marginTop: '10px', padding: '8px 14px', borderRadius: '10px', border: `1px solid ${T.tealBorder}`, background: 'transparent', color: T.tealLight, cursor: 'pointer', fontFamily: 'Georgia, serif' }}>Show more</button>}
        </>
      )}
    </section>
  )
}

function SpineDetail({ read, onClose, onDate, onFormat, onUnread, onEditTags }) {
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 100, overflowY: 'auto', padding: '20px' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: T.surface, borderRadius: '20px', maxWidth: '420px', margin: '40px auto', border: `1px solid ${T.goldBorder}`, overflow: 'hidden', fontFamily: 'Georgia, serif' }}>
        <div style={{ display: 'flex', gap: '14px', padding: '18px' }}>
          <div style={{ width: '90px', height: '135px', flexShrink: 0, borderRadius: '8px', overflow: 'hidden', background: T.card, display: 'grid', placeItems: 'center' }}>
            {read.cover ? <img src={read.cover} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: '36px' }}>📕</span>}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ color: T.white, fontSize: '18px', margin: '0 0 4px' }}>{read.title}</h2>
            <p style={{ color: T.tealLight, margin: '0 0 6px', fontSize: '14px' }}>{read.author}</p>
            {read.series && <p style={{ color: T.subtle, margin: '0 0 6px', fontSize: '12px' }}>📖 {read.series}{read.seriesPosition ? ` #${read.seriesPosition}` : ''}</p>}
            {read.pages > 0 && <p style={{ color: T.subtle, margin: 0, fontSize: '12px' }}>{read.pages} pages</p>}
          </div>
          <button onClick={onClose} aria-label="Close" style={{ alignSelf: 'flex-start', background: 'rgba(0,0,0,0.4)', border: 'none', color: T.white, borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer', fontSize: '18px' }}>×</button>
        </div>
        <div style={{ padding: '0 18px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: T.muted, fontSize: '13px' }}>
            Finished on
            <input type="date" value={read.finishedAt} onChange={e => e.target.value && onDate(e.target.value)}
              style={{ padding: '6px 8px', borderRadius: '8px', border: `1px solid ${T.tealBorder}`, background: T.card, color: T.white, fontFamily: 'Georgia, serif', colorScheme: 'dark' }} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: T.muted, fontSize: '13px' }}>
            Read as
            <select value={read.format || ''} onChange={e => onFormat(e.target.value)}
              style={{ padding: '6px 8px', borderRadius: '8px', border: `1px solid ${T.tealBorder}`, background: T.card, color: T.white, fontFamily: 'Georgia, serif' }}>
              <option value="">Not recorded</option>
              {['hardcover', 'paperback', 'ebook', 'audiobook'].map(format => <option key={format} value={format}>{FORMAT_NAMES[format]}</option>)}
            </select>
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ color: T.subtle, fontSize: '12px', flex: 1, minWidth: '160px' }}>
              {read.tags?.edited ? '✓ Your tags' : read.tags ? 'Tagged by the Sommelier' : 'Not tagged yet'}
              {read.tags?.spice_level != null ? ` · ${'🌶️'.repeat(read.tags.spice_level) || 'no spice'}` : ''}
            </span>
            <button onClick={onEditTags} style={{ padding: '6px 12px', borderRadius: '8px', border: 'none', background: T.gold, color: '#28121f', fontWeight: 'bold', cursor: 'pointer', fontSize: '12px', fontFamily: 'Georgia, serif' }}>✎ Edit my tags</button>
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <span style={{ color: T.subtle, fontSize: '12px', alignSelf: 'center' }}>Not actually finished?</span>
            {READING_STATUSES.filter(item => item.value !== 'read').map(item => (
              <button key={item.value} onClick={() => onUnread(item.value)} style={{ padding: '4px 10px', borderRadius: '12px', border: `1px solid ${T.tealBorder}`, background: 'transparent', color: T.muted, cursor: 'pointer', fontSize: '11px', fontFamily: 'Georgia, serif' }}>{item.icon} {item.label}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
