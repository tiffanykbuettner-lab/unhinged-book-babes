import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { T } from '../lib/theme'
import BarcodeScanner from '../components/BarcodeScanner'
import CoverUpload from '../components/CoverUpload'
import EditionFilter from '../components/EditionFilter'
import AddBookModal from '../components/AddBookModal'
import { fetchAll } from '../lib/fetchAll'
import FindCovers from '../components/FindCovers'
import { buildEditionOptions } from '../lib/editionFacets'
import { groupBooks, filterGroups, sortGroups, isSpecialEdition, FORMAT_LABELS } from '../lib/libraryGroups'
import { READING_STATUSES, STATUS_LABELS, ENTRY_FIELDS, setReadingStatus, setFinishedDate } from '../lib/readingStatus'
import TagEditor from '../components/TagEditor'
import { loadTagsForWork } from '../lib/bookTags'

const GROUP_PREF_KEY = 'bookcellar.library.groupByBook'

function readGroupPref() {
  try { return localStorage.getItem(GROUP_PREF_KEY) !== 'false' } catch { return true }
}

export default function Library() {
  const [books, setBooks] = useState([])
  const [loading, setLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)
  const [showBulkScanner, setShowBulkScanner] = useState(false)
  const [selectedBook, setSelectedBook] = useState(null)
  const [selectedGroupKey, setSelectedGroupKey] = useState(null)
  const [addFormatFor, setAddFormatFor] = useState(null)
  const [user, setUser] = useState(null)
  const [search, setSearch] = useState('')
  const [formatFilter, setFormatFilter] = useState('all')
  const [editionFilter, setEditionFilter] = useState('all')
  const [sortBy, setSortBy] = useState('recent')
  const [groupByBook, setGroupByBook] = useState(readGroupPref)
  const [entries, setEntries] = useState([])
  const [statusFilter, setStatusFilter] = useState('all')
  const [tagEditing, setTagEditing] = useState(null)

  const editionOptions = useMemo(() => buildEditionOptions(books), [books])
  const filtersActive = search.trim() !== '' || formatFilter !== 'all' || editionFilter !== 'all' || statusFilter !== 'all'
  const entriesByWork = useMemo(() => new Map(entries.map(entry => [entry.work_id, entry])), [entries])

  const groups = useMemo(() => groupBooks(books, groupByBook), [books, groupByBook])
  const shown = useMemo(
    () => sortGroups(filterGroups(groups, { search, formatFilter, editionFilter }), sortBy)
      .filter(group => statusFilter === 'all'
        || (statusFilter === 'none' ? !entriesByWork.get(group.workId) : entriesByWork.get(group.workId)?.status === statusFilter)),
    [groups, search, formatFilter, editionFilter, sortBy, statusFilter, entriesByWork]
  )
  const selectedGroup = selectedGroupKey ? groups.find(group => group.key === selectedGroupKey) : null

  function clearFilters() {
    setSearch('')
    setFormatFilter('all')
    setEditionFilter('all')
    setStatusFilter('all')
  }

  function chooseGrouping(value) {
    setGroupByBook(value)
    try { localStorage.setItem(GROUP_PREF_KEY, String(value)) } catch { /* private browsing: just don't remember */ }
  }

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      setUser(user)
      fetchBooks(user.id)
    })
  }, [])

  async function fetchBooks(userId) {
    // Loads every book, even past Supabase's 1,000-rows-per-request limit
    const { data } = await fetchAll(() => supabase
      .from('books').select('*, works(cover_image_url)').eq('owner_id', userId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true }))
    setBooks(data || [])
    setLoading(false)
    // Reading status lives on your reading list (shared with My TBR and the Reading Tracker).
    const { data: entryRows } = await fetchAll(() => supabase
      .from('tbr_entries').select(ENTRY_FIELDS).eq('user_id', userId).order('id', { ascending: true }))
    setEntries(entryRows || [])
  }

  async function changeStatus(group, status, finishedAt) {
    if (!group.workId) return
    try {
      const saved = await setReadingStatus({ userId: user.id, workId: group.workId, status, existing: entriesByWork.get(group.workId), finishedAt })
      setEntries(current => [...current.filter(entry => entry.id !== saved.id), saved])
    } catch (err) { alert(err.message) }
  }

  async function openTagEditor(group) {
    if (!group.workId) return
    try {
      const tags = await loadTagsForWork(group.workId)
      setTagEditing({ work: { id: group.workId, title: group.title, primary_author: group.author }, tags })
    } catch (err) { alert(err.message) }
  }

  async function changeFinishedDate(entry, date) {
    try {
      const saved = await setFinishedDate(entry.id, date)
      setEntries(current => current.map(item => (item.id === saved.id ? saved : item)))
    } catch (err) { alert(err.message) }
  }

  // ★ Make this the cover: one main copy per book. Tapping it again on the main copy un-picks it.
  async function setMainCopy(group, copy) {
    const makeMain = !copy.is_main_copy
    if (makeMain && group.workId) {
      const others = group.copies.filter(other => other.id !== copy.id && other.is_main_copy).map(other => other.id)
      if (others.length) {
        const { error } = await supabase.from('books').update({ is_main_copy: false }).in('id', others)
        if (error) { alert(`Couldn't change the cover: ${error.message}`); return }
      }
    }
    const { error } = await supabase.from('books').update({ is_main_copy: makeMain }).eq('id', copy.id)
    if (error) { alert(`Couldn't change the cover: ${error.message}`); return }
    fetchBooks(user.id)
  }

  const copyCount = books.length
  const headerCount = groupByBook
    ? `${shown.length.toLocaleString()} of ${groups.length.toLocaleString()} ${groups.length === 1 ? 'book' : 'books'} · ${copyCount.toLocaleString()} ${copyCount === 1 ? 'copy' : 'copies'}`
    : `${shown.length.toLocaleString()} of ${copyCount.toLocaleString()} ${copyCount === 1 ? 'copy' : 'copies'}`

  const toggleButton = active => ({
    padding: '6px 12px', border: 'none', cursor: 'pointer', fontFamily: 'Georgia, serif', fontSize: '12px', fontWeight: 'bold',
    background: active ? T.teal : 'transparent', color: active ? T.white : T.muted,
  })

  return (
    <div style={{ fontFamily: 'Georgia, serif', background: T.bg, minHeight: '100vh' }}>
      <div style={{ background: T.header, padding: '24px 20px 16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}>
          <div>
            <h1 style={{ color: T.white, margin: 0, fontSize: '24px', fontWeight: 'bold' }}>📖 My Library</h1>
            <p style={{ color: T.tealLight, margin: '4px 0 0', fontSize: '13px' }}>{headerCount}</p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={() => setShowBulkScanner(true)} style={{ background: T.goldDim, color: T.goldLight, border: `1px solid ${T.goldBorder}`, borderRadius: '20px', padding: '10px 14px', fontSize: '14px', fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>
              📚 Bulk Scan
            </button>
            <button onClick={() => setShowAdd(true)} style={{ background: T.teal, color: T.white, border: 'none', borderRadius: '20px', padding: '10px 18px', fontSize: '14px', fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif', boxShadow: '0 4px 15px rgba(13,148,136,0.4)' }}>
              + Add
            </button>
          </div>
        </div>

        <div style={{ position: 'relative', marginBottom: '12px' }}>
          <span style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', fontSize: '16px' }}>🔍</span>
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search by title, author, series, edition..."
            style={{ width: '100%', padding: '12px 16px 12px 40px', borderRadius: '12px', border: `1px solid ${T.tealBorder}`, background: 'rgba(255,255,255,0.05)', color: T.white, fontSize: '14px', boxSizing: 'border-box', outline: 'none', fontFamily: 'Georgia, serif' }} />
        </div>

        <div style={{ display: 'flex', gap: '8px', marginBottom: '10px', flexWrap: 'wrap' }}>
          {[
            { value: 'all', label: '📚 All' },
            { value: 'physical', label: '📖 Physical' },
            { value: 'ebook', label: '📱 Ebook' },
            { value: 'audiobook', label: '🎧 Audio' },
          ].map(f => (
            <button key={f.value} onClick={() => setFormatFilter(f.value)} style={{
              padding: '6px 14px', borderRadius: '20px', border: 'none', cursor: 'pointer',
              fontFamily: 'Georgia, serif', fontSize: '12px', fontWeight: 'bold',
              background: formatFilter === f.value ? T.teal : 'rgba(255,255,255,0.08)',
              color: formatFilter === f.value ? T.white : T.muted,
              boxShadow: formatFilter === f.value ? '0 2px 8px rgba(13,148,136,0.4)' : 'none',
              transition: 'all 0.2s'
            }}>
              {f.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          {editionOptions.length > 0 && (
            <EditionFilter options={editionOptions} value={editionFilter} onChange={setEditionFilter} />
          )}
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: T.muted, fontSize: '12px', fontFamily: 'Georgia, serif' }}>
            Sort
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value)}
              aria-label="Sort books"
              style={{ padding: '6px 10px', borderRadius: '20px', border: `1px solid ${T.tealBorder}`, background: T.surface, color: T.white, fontSize: '12px', fontFamily: 'Georgia, serif', cursor: 'pointer' }}
            >
              <option value="recent">Recently added</option>
              <option value="title">Title A–Z</option>
              <option value="author">Author A–Z</option>
            </select>
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: T.muted, fontSize: '12px', fontFamily: 'Georgia, serif' }}>
            Status
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              aria-label="Filter by reading status"
              style={{ padding: '6px 10px', borderRadius: '20px', border: `1px solid ${T.tealBorder}`, background: T.surface, color: T.white, fontSize: '12px', fontFamily: 'Georgia, serif', cursor: 'pointer' }}
            >
              <option value="all">All</option>
              {READING_STATUSES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              <option value="none">No status yet</option>
            </select>
          </label>
          <div role="group" aria-label="How to show your books" style={{ display: 'inline-flex', borderRadius: '20px', border: `1px solid ${T.tealBorder}`, overflow: 'hidden' }}>
            <button onClick={() => chooseGrouping(true)} aria-pressed={groupByBook} style={toggleButton(groupByBook)}>Group by book</button>
            <button onClick={() => chooseGrouping(false)} aria-pressed={!groupByBook} style={toggleButton(!groupByBook)}>Every copy</button>
          </div>
          {filtersActive && (
            <button onClick={clearFilters} style={{ background: 'none', border: 'none', padding: 0, color: T.tealLight, textDecoration: 'underline', cursor: 'pointer', fontSize: '12px', fontFamily: 'Georgia, serif' }}>
              Clear filters
            </button>
          )}
        </div>
      </div>

      <div style={{ padding: '16px' }}>
        {!loading && user && <FindCovers onFound={() => fetchBooks(user.id)} />}
        {loading ? (
          <p style={{ color: T.muted, textAlign: 'center', marginTop: '40px' }}>Loading your library...</p>
        ) : shown.length === 0 ? (
          <div style={{ textAlign: 'center', marginTop: '60px' }}>
            <div style={{ fontSize: '48px', marginBottom: '16px' }}>📖</div>
            <h3 style={{ color: T.white, marginBottom: '8px' }}>{filtersActive ? 'No books found' : 'Your library is empty'}</h3>
            <p style={{ color: T.muted, fontSize: '14px' }}>{filtersActive ? 'Try a different search or filter' : 'Add your first book to get started!'}</p>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '16px' }}>
            {shown.map(group => (
              <BookCard key={group.key} group={group} grouped={groupByBook} entry={entriesByWork.get(group.workId)}
                onOpen={() => (groupByBook ? setSelectedGroupKey(group.key) : setSelectedBook(group.copies[0]))} />
            ))}
          </div>
        )}
      </div>

      {showAdd && <AddBookModal onClose={() => setShowAdd(false)} onSave={() => { setShowAdd(false); fetchBooks(user.id) }} userId={user.id} />}
      {selectedGroup && !selectedBook && !addFormatFor && (
        <CopiesSheet
          group={selectedGroup}
          entry={entriesByWork.get(selectedGroup.workId)}
          onStatus={(status, finishedAt) => changeStatus(selectedGroup, status, finishedAt)}
          onFinishedDate={date => changeFinishedDate(entriesByWork.get(selectedGroup.workId), date)}
          onEditTags={() => openTagEditor(selectedGroup)}
          onClose={() => setSelectedGroupKey(null)}
          onEditCopy={copy => setSelectedBook(copy)}
          onMakeCover={copy => setMainCopy(selectedGroup, copy)}
          onAddFormat={() => setAddFormatFor(selectedGroup)}
        />
      )}
      {addFormatFor && (
        <AddBookModal
          heading="Add another format"
          saveLabel="✨ Add this copy"
          initial={{ title: addFormatFor.title, author: addFormatFor.author, series: addFormatFor.series, volume_number: addFormatFor.volume, format: 'paperback', ...(addFormatFor.workId ? { work_id: addFormatFor.workId } : {}) }}
          onClose={() => setAddFormatFor(null)}
          onSave={() => { setAddFormatFor(null); fetchBooks(user.id) }}
          userId={user.id}
        />
      )}
      {tagEditing && (
        <TagEditor work={tagEditing.work} tags={tagEditing.tags} onClose={() => setTagEditing(null)} onSaved={() => setTagEditing(null)} />
      )}
      {selectedBook && <BookDetailModal book={selectedBook} onClose={() => setSelectedBook(null)} onSave={() => { setSelectedBook(null); fetchBooks(user.id) }} />}
      {showBulkScanner && (
        <BarcodeScanner
          bulkMode={true}
          onClose={() => setShowBulkScanner(false)}
          onDetected={() => {}}
          onBulkComplete={async (books) => {
            setShowBulkScanner(false)
            if (books.length === 0) return
            const { data: existing } = await supabase.from('books').select('title').eq('owner_id', user.id)
            const existingTitles = new Set((existing || []).map(b => b.title?.toLowerCase().trim()))
            const newBooks = books
              .filter(b => !existingTitles.has(b.title?.toLowerCase().trim()))
              .map(b => ({ ...b, owner_id: user.id }))
            if (newBooks.length > 0) {
              await supabase.from('books').insert(newBooks)
              fetchBooks(user.id)
            }
            alert(`✅ Added ${newBooks.length} books! ${books.length - newBooks.length} duplicates skipped.`)
          }}
        />
      )}
    </div>
  )
}

const badgeStyle = { display: 'inline-block', background: T.goldDim, color: T.goldLight, borderRadius: '6px', padding: '2px 8px', fontSize: '10px', border: `1px solid ${T.goldBorder}` }

function BookCard({ group, grouped, entry, onOpen }) {
  const single = group.copies.length === 1
  const copy = group.copies[0]
  const editions = grouped ? group.editions : (copy.edition_name ? [copy.edition_name] : [])
  return (
    <div onClick={onOpen} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') onOpen() }}
      style={{ background: T.card, borderRadius: '14px', overflow: 'hidden', cursor: 'pointer', boxShadow: '0 4px 20px rgba(0,0,0,0.4)', border: `1px solid ${T.tealBorder}`, transition: 'transform 0.15s, box-shadow 0.15s', position: 'relative' }}
      onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.03)'; e.currentTarget.style.boxShadow = T.goldGlow }}
      onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)'; e.currentTarget.style.boxShadow = '0 4px 20px rgba(0,0,0,0.4)' }}>
      <div style={{ height: '200px', background: T.surface, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {group.cover
          ? <img src={group.cover} alt={group.title} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          : <span style={{ fontSize: '40px' }}>📚</span>}
      </div>
      {grouped && !single && (
        <span style={{ position: 'absolute', top: '8px', right: '8px', background: 'rgba(0,0,0,0.7)', color: T.goldLight, borderRadius: '10px', padding: '2px 8px', fontSize: '11px', fontWeight: 'bold' }}>
          {group.copies.length} copies
        </span>
      )}
      <div style={{ padding: '12px' }}>
        <p style={{ margin: 0, fontWeight: 'bold', fontSize: '13px', color: T.white, lineHeight: '1.3' }}>{group.title}</p>
        <p style={{ margin: '4px 0 0', fontSize: '12px', color: T.tealLight }}>{group.author}</p>
        {entry && <StatusPill entry={entry} />}
        <p style={{ margin: '6px 0 0', fontSize: '11px', color: T.subtle, lineHeight: 1.5 }}>
          {grouped ? group.formats.map(f => f.label).join(' · ') : FORMAT_LABELS[copy.format] || copy.format}
        </p>
        {editions.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '6px' }}>
            {editions.slice(0, 2).map(name => <span key={name} style={badgeStyle}>{name}</span>)}
            {editions.length > 2 && <span style={badgeStyle}>+{editions.length - 2} more</span>}
          </div>
        )}
      </div>
    </div>
  )
}

const STATUS_COLORS = { read: '#7bc6a4', currently_reading: '#e8c37a', want_to_read: '#9fb4d9', paused_dnf: '#b49aa6' }

function shortDate(iso) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function StatusPill({ entry }) {
  const item = READING_STATUSES.find(status => status.value === entry.status)
  if (!item) return null
  return (
    <span style={{ display: 'inline-block', marginTop: '6px', fontSize: '10px', fontWeight: 'bold', color: STATUS_COLORS[entry.status], border: `1px solid ${STATUS_COLORS[entry.status]}55`, borderRadius: '10px', padding: '1px 8px' }}>
      {item.icon} {item.short}{entry.status === 'read' && entry.finished_at ? ` · ${shortDate(entry.finished_at)}` : ''}
    </span>
  )
}

// Reading status for one book: Want to read / In progress / Read (with the date you finished) / DNF.
function StatusPicker({ entry, onStatus, onFinishedDate, onEditTags }) {
  const [saving, setSaving] = useState(false)
  const [justFinished, setJustFinished] = useState(false)
  async function pick(status) {
    if (saving || status === entry?.status) return
    setSaving(true)
    await onStatus(status)
    setSaving(false)
    setJustFinished(status === 'read')
  }
  return (
    <div style={{ margin: '0 0 16px', padding: '12px', borderRadius: '12px', background: T.card, border: `1px solid ${T.tealBorder}` }}>
      <p style={{ margin: '0 0 8px', color: T.tealLight, fontSize: '12px', fontWeight: 'bold' }}>Reading status</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {READING_STATUSES.map(item => {
          const active = entry?.status === item.value
          return (
            <button key={item.value} onClick={() => pick(item.value)} disabled={saving} aria-pressed={active}
              style={{ padding: '6px 12px', borderRadius: '16px', cursor: 'pointer', fontFamily: 'Georgia, serif', fontSize: '12px', fontWeight: 'bold',
                border: `1px solid ${active ? STATUS_COLORS[item.value] : T.tealBorder}`, background: active ? `${STATUS_COLORS[item.value]}22` : 'transparent', color: active ? STATUS_COLORS[item.value] : T.muted }}>
              {item.icon} {item.label}
            </button>
          )
        })}
      </div>
      {entry?.status === 'read' && (
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '10px', color: T.subtle, fontSize: '12px' }}>
          Finished on
          <input type="date" value={entry.finished_at || ''} onChange={e => onFinishedDate(e.target.value)}
            style={{ padding: '4px 8px', borderRadius: '8px', border: `1px solid ${T.tealBorder}`, background: T.surface, color: T.white, fontFamily: 'Georgia, serif', colorScheme: 'dark' }} />
          {!entry.finished_at && <span style={{ color: T.goldLight }}>· not on your Tracker shelves until it has a date</span>}
        </label>
      )}
      {justFinished && entry?.status === 'read' && (
        <div style={{ marginTop: '10px', padding: '10px', borderRadius: '10px', background: T.goldDim, border: `1px solid ${T.goldBorder}`, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ color: T.goldLight, fontSize: '12px', flex: 1 }}>🎉 Finished! Add your tags while it's fresh?</span>
          <button onClick={() => { setJustFinished(false); onEditTags() }} style={{ padding: '5px 10px', borderRadius: '8px', border: 'none', background: T.gold, color: '#28121f', fontWeight: 'bold', cursor: 'pointer', fontSize: '12px', fontFamily: 'Georgia, serif' }}>✎ Add tags</button>
          <button onClick={() => setJustFinished(false)} style={{ padding: '5px 8px', borderRadius: '8px', border: 'none', background: 'transparent', color: T.muted, cursor: 'pointer', fontSize: '12px', fontFamily: 'Georgia, serif' }}>Not now</button>
        </div>
      )}
      <button onClick={onEditTags} style={{ marginTop: '10px', padding: '6px 12px', borderRadius: '8px', border: `1px solid ${T.goldBorder}`, background: 'transparent', color: T.goldLight, cursor: 'pointer', fontSize: '12px', fontFamily: 'Georgia, serif' }}>✎ Edit tags</button>
      {!entry && <p style={{ margin: '8px 0 0', color: T.subtle, fontSize: '11px' }}>{STATUS_LABELS.want_to_read}, {STATUS_LABELS.currently_reading} or {STATUS_LABELS.read} — your choice also shows on My TBR.</p>}
    </div>
  )
}

// Titles that differ only in capitals or punctuation count as the same.
const sameTitleKey = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// Every copy you own of one book: tap Edit for a copy's details, ★ to make it the card's cover.
function CopiesSheet({ group, entry, onStatus, onFinishedDate, onEditTags, onClose, onEditCopy, onMakeCover, onAddFormat }) {
  const multiple = group.copies.length > 1
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 100, overflowY: 'auto', padding: '20px' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: T.surface, borderRadius: '20px', maxWidth: '480px', margin: '0 auto', overflow: 'hidden', border: `1px solid ${T.tealBorder}`, fontFamily: 'Georgia, serif' }}>
        <div style={{ height: '240px', background: T.card, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', position: 'relative' }}>
          {group.cover
            ? <img src={group.cover} alt={group.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            : <span style={{ fontSize: '80px' }}>📚</span>}
          <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(to top, ${T.surface} 0%, transparent 50%)` }} />
          <button onClick={onClose} aria-label="Close" style={{ position: 'absolute', top: '16px', right: '16px', background: 'rgba(0,0,0,0.6)', border: 'none', color: T.white, fontSize: '20px', cursor: 'pointer', borderRadius: '50%', width: '36px', height: '36px' }}>×</button>
        </div>
        <div style={{ padding: '20px' }}>
          <h2 style={{ color: T.white, margin: '0 0 4px', fontSize: '22px' }}>{group.title}</h2>
          <p style={{ color: T.tealLight, margin: '0 0 6px', fontSize: '15px' }}>{group.author}</p>
          {group.series && <p style={{ color: T.subtle, fontSize: '13px', margin: '0 0 6px' }}>📖 {group.series}{group.volume ? ` #${group.volume}` : ''}</p>}
          <p style={{ color: T.subtle, fontSize: '13px', margin: '0 0 16px' }}>
            {multiple ? `You own ${group.copies.length} copies` : 'You own 1 copy'} · {group.formats.map(f => f.label).join(' · ')}
          </p>
          {group.workId && <StatusPicker entry={entry} onStatus={onStatus} onFinishedDate={onFinishedDate} onEditTags={onEditTags} />}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {group.copies.map(copy => (
              <div key={copy.id} style={{ display: 'flex', gap: '12px', alignItems: 'center', background: T.card, borderRadius: '12px', padding: '10px', border: `1px solid ${copy.is_main_copy ? T.goldBorder : T.tealBorder}` }}>
                <div style={{ width: '48px', height: '72px', flexShrink: 0, borderRadius: '6px', overflow: 'hidden', background: T.surface, display: 'grid', placeItems: 'center' }}>
                  {copy.cover_image_url
                    ? <img src={copy.cover_image_url} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    : <span style={{ fontSize: '22px' }}>{copy.format === 'audiobook' ? '🎧' : copy.format === 'ebook' ? '📱' : '📖'}</span>}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ margin: 0, color: T.white, fontWeight: 'bold', fontSize: '14px' }}>
                    {FORMAT_LABELS[copy.format] || copy.format || 'Copy'}
                    {copy.is_main_copy && <span style={{ color: T.goldLight, fontWeight: 'normal', fontSize: '12px' }}> · ★ cover</span>}
                  </p>
                  {copy.edition_name && <p style={{ margin: '2px 0 0', color: T.goldLight, fontSize: '12px' }}>{copy.edition_name}{isSpecialEdition(copy) ? ' ✨' : ''}</p>}
                  {copy.special_features && <p style={{ margin: '2px 0 0', color: T.subtle, fontSize: '12px' }}>{copy.special_features}</p>}
                  {sameTitleKey(copy.title) !== sameTitleKey(group.title) && <p style={{ margin: '2px 0 0', color: T.subtle, fontSize: '11px', fontStyle: 'italic' }}>{copy.title}</p>}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flexShrink: 0 }}>
                  <button onClick={() => onEditCopy(copy)} style={{ padding: '6px 10px', borderRadius: '8px', background: T.teal, color: T.white, border: 'none', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>✏️ Edit</button>
                  {multiple && (
                    <button onClick={() => onMakeCover(copy)} title={copy.cover_image_url ? '' : 'This copy has no photo yet — add one with Edit'}
                      style={{ padding: '6px 10px', borderRadius: '8px', background: copy.is_main_copy ? T.goldDim : 'rgba(255,255,255,0.06)', color: copy.is_main_copy ? T.goldLight : T.muted, border: `1px solid ${copy.is_main_copy ? T.goldBorder : T.tealBorder}`, fontSize: '11px', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>
                      {copy.is_main_copy ? '★ Cover' : '☆ Make cover'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <button onClick={onAddFormat} style={{ width: '100%', marginTop: '16px', padding: '12px', borderRadius: '10px', background: 'rgba(255,255,255,0.05)', color: T.tealLight, border: `1px dashed ${T.tealBorder}`, fontSize: '14px', fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>
            + Add another format
          </button>
        </div>
      </div>
    </div>
  )
}


function BookDetailModal({ book, onClose, onSave }) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ ...book })
  const [loading, setLoading] = useState(false)

  function update(field, value) { setForm(f => ({ ...f, [field]: value })) }

  async function handleSave() {
    setLoading(true)
    await supabase.from('books').update({
      title: form.title, author: form.author, series: form.series,
      volume_number: form.volume_number, edition_name: form.edition_name,
      isbn: form.isbn, publisher: form.publisher, publication_year: form.publication_year,
      format: form.format, cover_image_url: form.cover_image_url,
      special_features: form.special_features, notes: form.notes, read_status: form.read_status
    }).eq('id', book.id)
    setLoading(false)
    onSave()
  }

  async function handleDelete() {
    if (!confirm('Remove this book from your library?')) return
    await supabase.from('books').delete().eq('id', book.id)
    onSave()
  }

  const inputStyle = { width: '100%', padding: '10px 12px', borderRadius: '8px', border: `1px solid ${T.tealBorder}`, background: 'rgba(255,255,255,0.05)', color: T.white, fontSize: '14px', boxSizing: 'border-box', outline: 'none', fontFamily: 'Georgia, serif' }
  const labelStyle = { display: 'block', color: T.tealLight, fontWeight: 'bold', marginBottom: '6px', fontSize: '13px' }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 100, overflowY: 'auto', padding: '20px' }}>
      <div style={{ background: T.surface, borderRadius: '20px', maxWidth: '480px', margin: '0 auto', overflow: 'hidden', border: `1px solid ${T.tealBorder}` }}>
        <div style={{ height: '280px', background: T.card, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', position: 'relative' }}>
          {form.cover_image_url || book.works?.cover_image_url
            ? <img src={form.cover_image_url || book.works?.cover_image_url} alt={form.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            : <span style={{ fontSize: '80px' }}>📚</span>}
          <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(to top, ${T.surface} 0%, transparent 50%)` }} />
          <button onClick={onClose} style={{ position: 'absolute', top: '16px', right: '16px', background: 'rgba(0,0,0,0.6)', border: 'none', color: T.white, fontSize: '20px', cursor: 'pointer', borderRadius: '50%', width: '36px', height: '36px' }}>×</button>
        </div>

        <div style={{ padding: '20px' }}>
          {!editing ? (
            <>
              <h2 style={{ color: T.white, margin: '0 0 4px', fontSize: '22px' }}>{book.title}</h2>
              <p style={{ color: T.tealLight, margin: '0 0 16px', fontSize: '15px' }}>{book.author}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
                {book.edition_name && <span style={{ background: T.goldDim, color: T.goldLight, borderRadius: '8px', padding: '4px 10px', fontSize: '12px', border: `1px solid ${T.goldBorder}` }}>{book.edition_name}</span>}
                {book.format && <span style={{ background: T.tealDim, color: T.tealLight, borderRadius: '8px', padding: '4px 10px', fontSize: '12px', border: `1px solid ${T.tealBorder}`, textTransform: 'capitalize' }}>{book.format}</span>}
                {book.read_status && <span style={{ background: T.tealDim, color: T.tealLight, borderRadius: '8px', padding: '4px 10px', fontSize: '12px', border: `1px solid ${T.tealBorder}`, textTransform: 'capitalize' }}>{book.read_status}</span>}
              </div>
              {book.series && <p style={{ color: T.subtle, fontSize: '13px', margin: '0 0 8px' }}>📖 {book.series}{book.volume_number ? ` #${book.volume_number}` : ''}</p>}
              {book.publisher && <p style={{ color: T.subtle, fontSize: '13px', margin: '0 0 8px' }}>🏛️ {book.publisher}{book.publication_year ? ` (${book.publication_year})` : ''}</p>}
              {book.isbn && <p style={{ color: T.subtle, fontSize: '13px', margin: '0 0 8px' }}>🔖 ISBN: {book.isbn}</p>}
              {book.special_features && <p style={{ color: T.goldLight, fontSize: '13px', margin: '0 0 8px' }}>✨ {book.special_features}</p>}
              {book.notes && <p style={{ color: T.subtle, fontSize: '13px', margin: '0 0 16px', fontStyle: 'italic' }}>"{book.notes}"</p>}
              <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
                <button onClick={() => setEditing(true)} style={{ flex: 1, padding: '12px', borderRadius: '10px', background: T.teal, color: T.white, border: 'none', fontSize: '14px', fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>✏️ Edit</button>
                <button onClick={handleDelete} style={{ padding: '12px 16px', borderRadius: '10px', background: 'rgba(239,68,68,0.1)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)', fontSize: '14px', cursor: 'pointer' }}>🗑️</button>
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <h3 style={{ color: T.white, margin: 0 }}>Edit Book</h3>
              <div><label style={labelStyle}>Title</label><input value={form.title} onChange={e => update('title', e.target.value)} style={inputStyle} /></div>
              <div><label style={labelStyle}>Author</label><input value={form.author || ''} onChange={e => update('author', e.target.value)} style={inputStyle} /></div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div><label style={labelStyle}>Series</label><input value={form.series || ''} onChange={e => update('series', e.target.value)} style={inputStyle} /></div>
                <div><label style={labelStyle}>Volume #</label><input value={form.volume_number || ''} onChange={e => update('volume_number', e.target.value)} style={inputStyle} /></div>
              </div>
              <div><label style={labelStyle}>Edition Name</label><input value={form.edition_name || ''} onChange={e => update('edition_name', e.target.value)} style={inputStyle} /></div>
              <div><label style={labelStyle}>Format</label>
                <select value={form.format || 'hardcover'} onChange={e => update('format', e.target.value)} style={inputStyle}>
                  <option value="hardcover">Hardcover</option>
                  <option value="paperback">Paperback</option>
                  <option value="ebook">Ebook</option>
                  <option value="audiobook">Audiobook</option>
                </select>
              </div>
              <div><label style={labelStyle}>Read Status</label>
                <select value={form.read_status || 'owned'} onChange={e => update('read_status', e.target.value)} style={inputStyle}>
                  <option value="owned">Owned</option>
                  <option value="unread">Unread</option>
                  <option value="read">Read</option>
                  <option value="rereading">Re-reading</option>
                </select>
              </div>
              <div><label style={labelStyle}>Special Features</label><input value={form.special_features || ''} onChange={e => update('special_features', e.target.value)} style={inputStyle} /></div>
              <div>
                <label style={labelStyle}>Cover Image</label>
                <CoverUpload currentUrl={form.cover_image_url} onUploaded={url => update('cover_image_url', url)} />
                <input value={form.cover_image_url || ''} onChange={e => update('cover_image_url', e.target.value)} placeholder="Or paste image URL" style={{ ...inputStyle, marginTop: '8px' }} />
              </div>
              <div><label style={labelStyle}>Notes</label><textarea value={form.notes || ''} onChange={e => update('notes', e.target.value)} rows={3} style={{ ...inputStyle, resize: 'vertical' }} /></div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button onClick={() => setEditing(false)} style={{ flex: 1, padding: '12px', borderRadius: '10px', background: 'rgba(255,255,255,0.05)', color: T.muted, border: `1px solid ${T.tealBorder}`, fontSize: '14px', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>Cancel</button>
                <button onClick={handleSave} disabled={loading} style={{ flex: 2, padding: '12px', borderRadius: '10px', background: T.teal, color: T.white, border: 'none', fontSize: '14px', fontWeight: 'bold', cursor: 'pointer', fontFamily: 'Georgia, serif' }}>
                  {loading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
