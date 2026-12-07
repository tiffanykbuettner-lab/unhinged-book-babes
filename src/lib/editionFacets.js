// Works out, for each Library book, which shop/box it came from and which
// special features it has — from its "Edition name" and "Special features".
// Spelling variants (Fairy loot / Fairyloot, Bookish box / Bookish Box,
// trailing spaces) all land in one filter option.

export const FEATURES = [
  { key: 'signed', label: 'Signed', test: text => /\bsign(ed|ing)\b/.test(text) },
  { key: 'special', label: 'Special edition', test: text => /\bspecial\b/.test(text) && !/\bauthor\b/.test(text) },
  { key: 'author', label: 'Author special edition', test: text => /\bauthor\b/.test(text) },
  { key: 'deluxe', label: 'Deluxe / limited', test: text => /\b(deluxe|limited)\b/.test(text) },
  { key: 'collector', label: "Collector's edition", test: text => /\bcollector/.test(text) },
  { key: 'exclusive', label: 'Exclusive', test: text => /\bexclusive\b/.test(text) },
  { key: 'arc', label: 'ARC (advance copy)', test: text => /\barc\b/.test(text) },
  { key: 'sprayed', label: 'Sprayed / stenciled edges', test: text => /\b(spray|sprayed|stencil|stenciled|edges)\b/.test(text) },
]

// Words that describe the edition rather than the shop or box it came from.
const EDITION_WORDS = /\b(special|signed|signing|edition|author|collector'?s?|deluxe|limited|hardcover|paperback|exclusive|arc)\b/gi

// Preferred spelling for names people commonly write differently.
const PREFERRED_NAMES = {
  'fairy loot': 'Fairyloot',
  fairyloot: 'Fairyloot',
  owlcrate: 'OwlCrate',
  'owl crate': 'OwlCrate',
  illumicrate: 'Illumicrate',
  'barnes and noble': 'Barnes & Noble',
  'b and n': 'Barnes & Noble',
  bn: 'Barnes & Noble',
  'bookish and spice': 'Bookish & Spice',
  'smut and sip': 'Smut & Sip',
  smutandsip: 'Smut & Sip',
  'page and wick': 'Page & Wick',
  'books are awesome': 'Books Are Awesome',
  'dark and disturbed': 'Dark and Disturbed',
}

const SMALL_WORDS = new Set(['and', 'of', 'the', 'a', 'an', 'in', 'on', 'for'])

export function nameKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function tidyCase(value) {
  return value
    .split(' ')
    .map((word, index) => {
      if (word !== word.toLowerCase()) return word // keep deliberate capitals like OwlCrate or ARC
      if (index > 0 && SMALL_WORDS.has(word)) return word
      return word.charAt(0).toUpperCase() + word.slice(1)
    })
    .join(' ')
}

// The shop/box part of an edition name, e.g. "Books are Awesome Signed Edition" -> "Books are Awesome".
export function sourceOf(editionName) {
  const raw = String(editionName || '').replace(/[’]/g, "'").split(/\s[-–—]\s/)[0]
  const stripped = raw.replace(EDITION_WORDS, ' ').replace(/\s+/g, ' ').replace(/^[\s,&-]+|[\s,&-]+$/g, '').trim()
  if (!stripped) return null
  const rawKey = nameKey(stripped)
  if (!rawKey) return null
  const preferred = PREFERRED_NAMES[rawKey] || PREFERRED_NAMES[rawKey.replace(/ /g, '')]
  // Variants with a preferred spelling share one key, so they become one filter option.
  return preferred ? { key: nameKey(preferred), label: preferred } : { key: rawKey, label: tidyCase(stripped) }
}

export function facetsOf(book) {
  const editionText = String(book.edition_name || '').toLowerCase().replace(/[’]/g, "'")
  const featureText = `${editionText} ${String(book.special_features || '').toLowerCase()}`
  return {
    source: book.edition_name ? sourceOf(book.edition_name) : null,
    features: FEATURES.filter(feature => feature.test(featureText)).map(feature => feature.key),
  }
}

// Builds the dropdown's options (with counts) from the whole Library.
export function buildEditionOptions(books) {
  const sources = new Map()
  const featureCounts = new Map()

  for (const book of books) {
    const { source, features } = facetsOf(book)
    if (source) {
      const entry = sources.get(source.key) || { count: 0, labels: new Map() }
      entry.count += 1
      entry.labels.set(source.label, (entry.labels.get(source.label) || 0) + 1)
      sources.set(source.key, entry)
    }
    for (const key of features) featureCounts.set(key, (featureCounts.get(key) || 0) + 1)
  }

  const sourceOptions = [...sources.entries()]
    .map(([key, entry]) => ({
      group: 'Shops & boxes',
      value: `src:${key}`,
      // Show the most-used spelling
      label: [...entry.labels.entries()].sort((a, b) => b[1] - a[1])[0][0],
      count: entry.count,
    }))
    .sort((a, b) => a.label.localeCompare(b.label))

  const featureOptions = FEATURES
    .filter(feature => featureCounts.get(feature.key))
    .map(feature => ({ group: 'Special features', value: `feat:${feature.key}`, label: feature.label, count: featureCounts.get(feature.key) }))

  return [...sourceOptions, ...featureOptions]
}

export function matchesEdition(book, filterValue) {
  if (!filterValue || filterValue === 'all') return true
  const { source, features } = facetsOf(book)
  if (filterValue.startsWith('src:')) return source?.key === filterValue.slice(4)
  if (filterValue.startsWith('feat:')) return features.includes(filterValue.slice(5))
  return true
}
