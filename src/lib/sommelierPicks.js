// Narrows your Want-to-Read list down to the best ~40 candidates for what
// you asked for, before the AI makes the final picks. Runs in the browser.

import { TAG_VOCABULARY } from './tagVocabulary'

// The chips shown on the Sommelier screen, grouped.
export const CHIP_GROUPS = [
  { key: 'season', title: 'Season', values: TAG_VOCABULARY.season },
  { key: 'mood', title: 'Vibe', values: TAG_VOCABULARY.mood },
  { key: 'genre', title: 'Genre', values: TAG_VOCABULARY.genre },
  {
    key: 'trope',
    title: 'Tropes',
    // Seasonal tropes are covered by the Season chips
    values: TAG_VOCABULARY.trope.filter(value => !['holiday', 'christmas', 'spooky season', 'fall / autumn'].includes(value)),
  },
]

// Season chips also match the seasonal tropes the tagger may have used.
const SEASON_ALIASES = {
  'spooky season': [['trope', 'spooky season']],
  fall: [['trope', 'fall / autumn']],
  'christmas / winter': [['trope', 'christmas'], ['trope', 'holiday'], ['trope', 'holiday romance']],
  'summer / beach': [],
}

export const chipId = (key, value) => `${key}:${value}`

export function chipLabel(id) {
  return id.slice(id.indexOf(':') + 1)
}

function bookMatchesChip(tags, id) {
  const key = id.slice(0, id.indexOf(':'))
  const value = chipLabel(id)
  if (!tags) return false
  if (tags[key]?.includes(value)) return true
  if (key === 'season') return (SEASON_ALIASES[value] || []).some(([k, v]) => tags[k]?.includes(v))
  return false
}

const overlap = (a = [], b = []) => a.filter(value => b.includes(value)).length

export function tagSummary(tags) {
  if (!tags) return ''
  return [...tags.genre, ...tags.trope.slice(0, 4), ...tags.mood.slice(0, 2)].join(', ')
}

// catalog items: { id, title, primary_author, series_name, description, entry, isOwned, ownedFormats, tags }
// options: { chips:[ids], spiceMin, spiceMax, likeWorkId, priorityMode, preferredFormat, lovedTropes:Map }
export function shortlist(catalog, options, limit = 40) {
  const { chips = [], spiceMin = 0, spiceMax = 5, likeWorkId = null, priorityMode = 'surprise', preferredFormat = null, lovedTropes = new Map() } = options
  const spiceLimited = spiceMin > 0 || spiceMax < 5
  const likeBook = likeWorkId ? catalog.find(item => item.id === likeWorkId) : null

  const scored = []
  for (const item of catalog) {
    if (item.entry?.status !== 'want_to_read') continue
    if (likeBook && item.id === likeBook.id) continue
    const tags = item.tags
    const spice = tags?.spice_level

    // Spice range: books with a known spice outside the range are left out.
    if (spice != null && (spice < spiceMin || spice > spiceMax)) continue

    const matchedChips = chips.filter(id => bookMatchesChip(tags, id))
    if (chips.length && !matchedChips.length) continue

    let score = matchedChips.length * 3
    if (likeBook?.tags && tags) {
      score += overlap(tags.trope, likeBook.tags.trope) * 2
      score += overlap(tags.genre, likeBook.tags.genre) * 1.5
      score += overlap(tags.mood, likeBook.tags.mood)
    }
    for (const trope of tags?.trope || []) score += Math.min(lovedTropes.get(trope) || 0, 3) * 0.3
    score += Number(item.entry?.priority || 0)
    if (priorityMode === 'owned-first' && item.isOwned) score += 4
    if (priorityMode === 'unowned-first' && !item.isOwned) score += 4
    if (preferredFormat && item.ownedFormats?.includes(preferredFormat)) score += 3
    if (spiceLimited && spice == null) score -= 2 // unknown spice when you asked for a range
    if (!tags) score -= 3 // not tagged yet
    else if (tags.unsure) score -= 1.5 // lightly tagged
    score += Math.random() * 0.75 // a little variety between runs

    scored.push({ item, score, matchedChips })
  }

  scored.sort((a, b) => b.score - a.score)
  return { candidates: scored.slice(0, limit), totalMatching: scored.length, likeBook }
}

// Shapes one candidate for the server (small and tag-focused).
export function toCandidatePayload({ item }) {
  const tags = item.tags
  return {
    title: item.title,
    author: item.primary_author || '',
    series: item.series_name ? `${item.series_name}${item.series_position != null ? ` #${item.series_position}` : ''}` : '',
    owned: Boolean(item.isOwned),
    ownedFormats: item.ownedFormats || [],
    spice: tags?.spice_level ?? null,
    genres: tags?.genre || [],
    tropes: tags?.trope || [],
    moods: tags?.mood || [],
    seasons: tags?.season || [],
    warnings: tags?.content_warning || [],
    unsure: Boolean(!tags || tags.unsure),
    description: item.description ? String(item.description).slice(0, 280) : '',
  }
}
