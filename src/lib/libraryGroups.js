// Groups Library copies into one card per book (copies share a catalog work_id),
// picks the card's cover, and summarises the formats you own.
import { facetsOf, matchesEdition } from './editionFacets.js'

export const FORMAT_LABELS = { hardcover: 'Hardcover', paperback: 'Paperback', ebook: 'Ebook', audiobook: 'Audio', other: 'Other' }
const FORMAT_ORDER = ['hardcover', 'paperback', 'other', 'ebook', 'audiobook']
const FORMAT_ICONS = { hardcover: '📖', paperback: '📖', other: '📚', ebook: '📱', audiobook: '🎧' }

export const isPhysical = copy => copy.format === 'hardcover' || copy.format === 'paperback'
const hasPhoto = copy => Boolean(String(copy.cover_image_url || '').trim())

// A special edition: signed / sprayed edges / exclusive etc., or a named edition that isn't just "standard".
export function isSpecialEdition(copy) {
  if (facetsOf(copy).features.length > 0) return true
  const name = String(copy.edition_name || '').trim()
  return Boolean(name) && !/^(standard|regular|original|first|mass[- ]market|trade)\b/i.test(name)
}

// Which copy's picture the card shows. Copies arrive newest first, so ties go to the newest.
export function pickCoverCopy(copies) {
  return copies.find(copy => copy.is_main_copy)
    || copies.find(copy => isPhysical(copy) && isSpecialEdition(copy) && hasPhoto(copy))
    || copies.find(copy => isPhysical(copy) && hasPhoto(copy))
    || copies.find(hasPhoto)
    || null
}

export function coverUrlOf(copies) {
  const chosen = pickCoverCopy(copies)
  const own = chosen && String(chosen.cover_image_url || '').trim()
  return own || copies.find(copy => copy.works?.cover_image_url)?.works.cover_image_url || null
}

// "📖 Hardcover ×2 · 📱 Ebook · 🎧 Audio"
export function formatSummary(copies) {
  const counts = new Map()
  for (const copy of copies) {
    const format = FORMAT_LABELS[copy.format] ? copy.format : 'other'
    counts.set(format, (counts.get(format) || 0) + 1)
  }
  return FORMAT_ORDER.filter(format => counts.has(format)).map(format => ({
    format,
    label: `${FORMAT_ICONS[format]} ${FORMAT_LABELS[format]}${counts.get(format) > 1 ? ` ×${counts.get(format)}` : ''}`,
  }))
}

// Physical special editions first, then other physical, then ebook, then audio; the main copy on top.
function copyRank(copy) {
  if (copy.is_main_copy) return 0
  if (isPhysical(copy) && isSpecialEdition(copy)) return 1
  return 2 + FORMAT_ORDER.indexOf(FORMAT_LABELS[copy.format] ? copy.format : 'other')
}

const time = value => (value ? new Date(value).getTime() : 0)

// books: Library rows, newest first. groupByBook false = one card per copy (the old view).
export function groupBooks(books, groupByBook = true) {
  const groups = new Map()
  for (const book of books) {
    const key = groupByBook && book.work_id ? `w:${book.work_id}` : `b:${book.id}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(book)
  }
  return [...groups.entries()].map(([key, copies]) => {
    const sorted = [...copies].sort((a, b) => copyRank(a) - copyRank(b) || time(b.created_at) - time(a.created_at))
    const lead = pickCoverCopy(copies) || copies.find(isPhysical) || sorted[0]
    const editions = [...new Set(copies.map(copy => String(copy.edition_name || '').trim()).filter(Boolean))]
    return {
      key,
      workId: lead.work_id || null,
      title: lead.title,
      author: lead.author || copies.find(copy => copy.author)?.author || '',
      series: lead.series || copies.find(copy => copy.series)?.series || '',
      volume: lead.volume_number || copies.find(copy => copy.volume_number)?.volume_number || '',
      copies: sorted,
      cover: coverUrlOf(copies),
      formats: formatSummary(copies),
      editions,
      latestAdded: Math.max(...copies.map(copy => time(copy.created_at))),
    }
  })
}

function copyMatchesFormat(copy, formatFilter) {
  if (formatFilter === 'all') return true
  if (formatFilter === 'physical') return isPhysical(copy)
  return copy.format === formatFilter
}

// A card matches when the search text matches any of its copies, and one copy
// matches both the format and edition filters.
export function filterGroups(groups, { search = '', formatFilter = 'all', editionFilter = 'all' }) {
  const q = search.trim().toLowerCase()
  return groups.filter(group => {
    if (q && !group.copies.some(copy =>
      [copy.title, copy.author, copy.series, copy.edition_name].some(value => value?.toLowerCase().includes(q)))) return false
    return group.copies.some(copy => copyMatchesFormat(copy, formatFilter) && matchesEdition(copy, editionFilter))
  })
}

export function sortGroups(groups, sortBy) {
  const list = [...groups]
  if (sortBy === 'title') return list.sort((a, b) => (a.title || '').localeCompare(b.title || ''))
  if (sortBy === 'author') return list.sort((a, b) => (a.author || '').localeCompare(b.author || '') || (a.title || '').localeCompare(b.title || ''))
  return list.sort((a, b) => b.latestAdded - a.latestAdded)
}
