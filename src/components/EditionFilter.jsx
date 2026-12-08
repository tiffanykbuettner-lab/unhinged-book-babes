import { useEffect, useMemo, useRef, useState } from 'react'
import { T } from '../lib/theme'

// One searchable "Edition" dropdown with grouped options and counts,
// replacing the long row of edition pills on My Library.
export default function EditionFilter({ options, value, onChange }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const wrapperRef = useRef(null)
  const searchRef = useRef(null)

  const selected = options.find(option => option.value === value)

  useEffect(() => {
    if (!open) return
    searchRef.current?.focus()
    const closeOnOutside = event => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) setOpen(false)
    }
    const closeOnEscape = event => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', closeOnOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  const groups = useMemo(() => {
    const term = query.trim().toLowerCase()
    const matching = options.filter(option => !term || option.label.toLowerCase().includes(term))
    const byGroup = new Map()
    for (const option of matching) {
      if (!byGroup.has(option.group)) byGroup.set(option.group, [])
      byGroup.get(option.group).push(option)
    }
    return [...byGroup.entries()]
  }, [options, query])

  function choose(nextValue) {
    onChange(nextValue)
    setOpen(false)
    setQuery('')
  }

  const triggerActive = value !== 'all'

  return (
    <div ref={wrapperRef} style={{ position: 'relative' }}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(current => !current)}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: '8px',
          padding: '7px 14px', borderRadius: '20px', cursor: 'pointer',
          fontFamily: 'Georgia, serif', fontSize: '12px', fontWeight: 'bold',
          border: `1px solid ${T.goldBorder}`,
          background: triggerActive ? T.goldDim : 'transparent',
          color: triggerActive ? T.goldLight : T.muted,
        }}
      >
        ✨ Edition: {selected ? `${selected.label} (${selected.count})` : 'All'}
        <span aria-hidden="true" style={{ fontSize: '10px' }}>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div
          role="listbox"
          style={{
            position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 50,
            width: '290px', maxHeight: '380px', overflowY: 'auto',
            background: T.surface, border: `1px solid ${T.goldBorder}`, borderRadius: '12px',
            boxShadow: '0 12px 32px rgba(0,0,0,0.45)', padding: '8px',
          }}
        >
          <input
            ref={searchRef}
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search editions…"
            aria-label="Search editions"
            style={{
              width: '100%', boxSizing: 'border-box', padding: '8px 10px', marginBottom: '6px',
              borderRadius: '8px', border: `1px solid ${T.tealBorder}`, background: 'rgba(255,255,255,0.05)',
              color: T.white, fontSize: '13px', outline: 'none', fontFamily: 'Georgia, serif',
            }}
          />

          <OptionRow label="All editions" active={value === 'all'} onClick={() => choose('all')} />

          {groups.map(([group, items]) => (
            <div key={group} style={{ marginTop: '6px' }}>
              <div style={{ color: T.gold, fontSize: '10px', letterSpacing: '0.12em', textTransform: 'uppercase', padding: '6px 8px 4px' }}>
                {group}
              </div>
              {items.map(option => (
                <OptionRow
                  key={option.value}
                  label={option.label}
                  count={option.count}
                  active={value === option.value}
                  onClick={() => choose(option.value)}
                />
              ))}
            </div>
          ))}

          {groups.length === 0 && (
            <div style={{ color: T.muted, fontSize: '12px', padding: '8px' }}>No editions match "{query}".</div>
          )}
        </div>
      )}
    </div>
  )
}

function OptionRow({ label, count, active, onClick }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      onClick={onClick}
      style={{
        display: 'flex', justifyContent: 'space-between', width: '100%',
        padding: '7px 8px', border: 'none', borderRadius: '6px', cursor: 'pointer', textAlign: 'left',
        fontFamily: 'Georgia, serif', fontSize: '13px',
        background: active ? T.goldDim : 'transparent',
        color: active ? T.goldLight : T.white,
      }}
    >
      <span>{label}</span>
      {count != null && <span style={{ color: T.muted, fontSize: '12px' }}>{count}</span>}
    </button>
  )
}
