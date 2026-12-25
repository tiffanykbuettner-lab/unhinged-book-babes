// Narrows your Want-to-Read list down to the best ~40 candidates for what
// you asked for, before the AI makes the final picks. Runs in the browser.

import { TAG_VOCABULARY, VIBE_SECTIONS, ROMANCE_GENRES } from './tagVocabulary'

// The chips shown on the Sommelier screen, grouped.
export const CHIP_GROUPS = [
  { key: 'season', title: 'Season', values: TAG_VOCABULARY.season },
  ...VIBE_SECTIONS.map(section => ({ key: section.key, title: section.title, question: section.question, values: TAG_VOCABULARY[section.key] })),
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

// Vibes that go well together. A book with a related vibe gets partial credit,
// so "funny + action-packed" still finds a book tagged "chaotic + action-packed".
const COMPANION_LIST = {
  'funny / banter': ['chaotic', 'absurd', 'whimsical', 'heartwarming'],
  'action-packed': ['fast-paced', 'high-stakes', 'intense', 'adventurous', 'epic', 'chaotic'],
  'fast-paced': ['suspenseful', 'twisty', 'high-stakes'],
  dark: ['gritty', 'intense', 'eerie / creepy', 'angsty', 'emotionally devastating'],
  cozy: ['heartwarming', 'whimsical', 'hopeful'],
  angsty: ['emotionally devastating', 'slow burn'],
  swoony: ['slow burn', 'heartwarming'],
  hopeful: ['heartwarming', 'wonder / awe'],
  'wonder / awe': ['epic', 'immersive', 'mind-bending', 'thought-provoking', 'adventurous'],
  intense: ['high-stakes', 'suspenseful'],
  'high-stakes': ['epic', 'suspenseful'],
  suspenseful: ['twisty', 'eerie / creepy'],
  twisty: ['mind-bending'],
  immersive: ['epic', 'atmospheric'],
  'mind-bending': ['surreal', 'thought-provoking'],
  'emotionally devastating': ['thought-provoking'],
  'slow burn': ['atmospheric'],
  gritty: ['dystopian', 'intense'],
  whimsical: ['absurd'],
  atmospheric: ['eerie / creepy', 'dark academia'],
  chaotic: ['absurd'],
  adventurous: ['epic'],
  dystopian: ['high-stakes'],
  surreal: ['whimsical', 'eerie / creepy'],
  'dark academia': ['twisty'],
  // Related genres
  'science fiction': ['space opera', 'dystopian / post-apocalyptic', 'LitRPG / progression fantasy'],
  'space opera': ['science fiction'],
  fantasy: ['LitRPG / progression fantasy', 'romantasy'],
  thriller: ['psychological thriller', 'crime', 'mystery / whodunit'],
  'psychological thriller': ['thriller', 'mystery / whodunit'],
  'mystery / whodunit': ['crime', 'thriller'],
  crime: ['thriller', 'mystery / whodunit'],
  horror: ['eerie / creepy'],
}
// Both directions: if A goes with B, B goes with A.
const COMPANIONS = new Map()
for (const [value, related] of Object.entries(COMPANION_LIST)) {
  for (const other of related) {
    for (const [a, b] of [[value, other], [other, value]]) {
      if (!COMPANIONS.has(a)) COMPANIONS.set(a, new Set())
      COMPANIONS.get(a).add(b)
    }
  }
}
const VIBE_KEYS = VIBE_SECTIONS.map(section => section.key)
const NO_ROMANCE_CHIP = 'genre:no romance'

// Every vibe and genre a book has, for partial matches.
function bookFeel(tags) {
  return new Set([...VIBE_KEYS.flatMap(key => tags?.[key] || []), ...(tags?.genre || [])])
}

// Is a book close to a chip without matching it exactly? (vibes and genres only)
function nearChip(feel, id) {
  const key = id.slice(0, id.indexOf(':'))
  if (!VIBE_KEYS.includes(key) && key !== 'genre') return false
  const related = COMPANIONS.get(chipLabel(id))
  return Boolean(related && [...related].some(value => feel.has(value)))
}

export function isRomance(tags) {
  return Boolean(tags?.genre?.some(genre => ROMANCE_GENRES.includes(genre)))
}

// How well one book fits the chips: exact matches count fully, related vibes count half,
// and matching ALL of your picks earns a bonus. Returns null if it doesn't fit at all.
export function chipFit(tags, chips) {
  const wanted = chips.filter(id => id !== NO_ROMANCE_CHIP)
  if (chips.includes(NO_ROMANCE_CHIP) && isRomance(tags)) return null
  const noRomanceBonus = chips.includes(NO_ROMANCE_CHIP) && tags?.genre?.includes('no romance') ? 2 : 0
  if (!wanted.length) return { score: noRomanceBonus, matched: [], near: [] }
  const feel = bookFeel(tags)
  const matched = wanted.filter(id => bookMatchesChip(tags, id))
  const near = wanted.filter(id => !matched.includes(id) && nearChip(feel, id))
  const credit = matched.length + near.length * 0.5
  if (credit < 1) return null
  const coverage = credit / wanted.length
  let score = matched.length * 3 + near.length * 1.25 + coverage * coverage * 6 + noRomanceBonus
  if (wanted.length > 1 && matched.length === wanted.length) score += 2 // every single pick matched
  return { score, matched, near }
}

export function tagSummary(tags) {
  if (!tags) return ''
  return [...tags.genre, ...tags.trope.slice(0, 4), ...tags.mood.slice(0, 2), ...(tags.experience || []).slice(0, 2), ...(tags.atmosphere || []).slice(0, 1)].join(', ')
}

const AUDIO_LABEL = 'Audible / audiobook'
const normalise = value => String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

// Does this book match the narration / narrator you asked for? true, false, or null (we don't know yet).
export function audioMatch(item, { narration = [], narrator = '' } = {}) {
  let result = true
  if (narration.length) {
    const known = item.tags?.narration || []
    if (!known.length) result = null
    else if (!known.some(value => narration.includes(value))) return false
  }
  const wanted = normalise(narrator)
  if (wanted) {
    const names = (item.narrators || []).map(normalise)
    if (!names.length) result = null
    else if (!names.some(name => name.includes(wanted))) return false
  }
  return result
}

// catalog items: { id, title, primary_author, series_name, description, entry, isOwned, ownedFormats, tags,
//                  audiobookStatus, narrators, audioChecked }
// options: { chips:[ids], spiceMin, spiceMax, likeWorkId, priorityMode, preferredFormat, lovedTropes:Map,
//            narration:[values], narrator:'name' }
// priorityMode: surprise | owned-first | unowned-first | owned-only | unowned-only
// preferredFormat: a label like 'Audible / audiobook' (or null). With "only books I own" it must be a format you own.
export function shortlist(catalog, options, limit = 40) {
  const { chips = [], spiceMin = 0, spiceMax = 5, likeWorkId = null, priorityMode = 'surprise', preferredFormat = null, lovedTropes = new Map(),
    narration = [], narrator = '' } = options
  const wantsAudio = preferredFormat === AUDIO_LABEL
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const spiceLimited = spiceMin > 0 || spiceMax < 5
  const likeBook = likeWorkId ? catalog.find(item => item.id === likeWorkId) : null

  const scored = []
  for (const item of catalog) {
    if (item.entry?.status !== 'want_to_read') continue
    if (item.entry?.snoozed_until && item.entry.snoozed_until > today) continue // "not feeling it" for now
    if (likeBook && item.id === likeBook.id) continue
    if (priorityMode === 'owned-only' && !item.isOwned) continue
    if (priorityMode === 'unowned-only' && item.isOwned) continue
    const ownsFormat = Boolean(preferredFormat && item.ownedFormats?.includes(preferredFormat))
    if (priorityMode === 'owned-only' && preferredFormat && !ownsFormat) continue
    // Audio: skip books we know have no audiobook (unless you own one), and books whose narration doesn't match.
    let audio = null
    if (wantsAudio) {
      if (!ownsFormat && item.audiobookStatus === 'none') continue
      audio = audioMatch(item, { narration, narrator })
      if (audio === false) continue
    }
    const tags = item.tags
    const spice = tags?.spice_level

    // Spice range: books with a known spice outside the range are left out.
    if (spice != null && (spice < spiceMin || spice > spiceMax)) continue

    const fit = chipFit(tags, chips)
    if (!fit) continue
    const matchedChips = fit.matched

    let score = fit.score
    if (likeBook?.tags && tags) {
      score += overlap(tags.trope, likeBook.tags.trope) * 2
      score += overlap(tags.genre, likeBook.tags.genre) * 1.5
      for (const key of VIBE_KEYS) score += overlap(tags[key], likeBook.tags[key])
    }
    for (const trope of tags?.trope || []) score += Math.min(lovedTropes.get(trope) || 0, 3) * 0.3
    score += Number(item.entry?.priority || 0)
    if (priorityMode === 'owned-first' && item.isOwned) score += 4
    if (priorityMode === 'unowned-first' && !item.isOwned) score += 4
    if (ownsFormat) score += 3
    if (wantsAudio && !ownsFormat && item.audiobookStatus === 'available') score += 2
    if (audio === true && (narration.length || narrator)) score += 3
    if (spiceLimited && spice == null) score -= 2 // unknown spice when you asked for a range
    if (!tags) score -= 3 // not tagged yet
    else if (tags.unsure) score -= 1.5 // lightly tagged
    score += Math.random() * 0.75 // a little variety between runs

    scored.push({ item, score, matchedChips, nearChips: fit.near, audioUnknown: audio === null })
  }

  scored.sort((a, b) => b.score - a.score)
  return { candidates: scored.slice(0, limit), totalMatching: scored.length, likeBook }
}

// "audiobook available · narrated by A & B · duet narration" (empty if we know nothing)
export function audioSummary(item) {
  const parts = []
  if (item.ownedFormats?.includes(AUDIO_LABEL)) parts.push('she owns the audiobook')
  else if (item.audiobookStatus === 'available') parts.push('audiobook available')
  else if (item.audiobookStatus === 'none') parts.push('no audiobook')
  if (item.narrators?.length) parts.push(`narrated by ${item.narrators.slice(0, 4).join(' & ')}`)
  if (item.tags?.narration?.length) parts.push(item.tags.narration.join(', '))
  return parts.join(' · ')
}

// Shapes one candidate for the server (small and tag-focused).
export function toCandidatePayload({ item, nearChips = [] }) {
  const tags = item.tags
  return {
    title: item.title,
    author: item.primary_author || '',
    series: item.series_name ? `${item.series_name}${item.series_position != null ? ` #${item.series_position}` : ''}` : '',
    owned: Boolean(item.isOwned),
    ownedFormats: item.ownedFormats || [],
    audio: audioSummary(item),
    spice: tags?.spice_level ?? null,
    genres: tags?.genre || [],
    tropes: tags?.trope || [],
    moods: tags?.mood || [],
    experiences: tags?.experience || [],
    atmospheres: tags?.atmosphere || [],
    closeTo: nearChips.map(chipLabel),
    seasons: tags?.season || [],
    warnings: tags?.content_warning || [],
    unsure: Boolean(!tags || tags.unsure),
    description: item.description ? String(item.description).slice(0, 280) : '',
  }
}
