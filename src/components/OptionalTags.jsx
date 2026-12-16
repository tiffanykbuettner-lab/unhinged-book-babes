import { useState } from 'react'
import { T } from '../lib/theme'
import { TagPicker } from './TagEditor'
import { draftHasTags } from '../lib/bookTags'

// "🏷 Add your tags (optional)" — a fold-out tag picker for the add-a-book forms.
// Anything left empty is filled in later by "Tag my books" on the Sommelier page.
export default function OptionalTags({ draft, setDraft }) {
  const [open, setOpen] = useState(false)
  const count = ['genre', 'trope', 'mood', 'season', 'content_warning', 'narration'].reduce((sum, key) => sum + draft[key].length, 0) + (draft.spice_level != null ? 1 : 0)
  return (
    <div style={{ border: `1px solid ${T.goldBorder}`, borderRadius: '10px', overflow: 'hidden' }}>
      <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open}
        style={{ width: '100%', textAlign: 'left', padding: '10px 12px', background: 'transparent', border: 'none', color: T.goldLight, cursor: 'pointer', fontSize: '13px', fontWeight: 'bold', fontFamily: 'inherit' }}>
        🏷 Add your tags <span style={{ color: T.muted, fontWeight: 'normal' }}>(optional{draftHasTags(draft) ? ` · ${count} picked` : ''})</span> {open ? '▴' : '▾'}
      </button>
      {open && (
        <div style={{ padding: '4px 12px 12px', maxHeight: '45vh', overflowY: 'auto' }}>
          <p style={{ color: T.muted, fontSize: '12px', margin: '0 0 10px' }}>Pick what you know. Anything you leave empty, the Sommelier fills in later.</p>
          <TagPicker draft={draft} setDraft={setDraft} />
        </div>
      )}
    </div>
  )
}
