// Prompt, answer form and answer checking for the Sommelier recommendations.

export const PICK_TOOL_NAME = 'recommend_books'
export const MAX_PICKS = 5

export function pickTool() {
  return {
    name: PICK_TOOL_NAME,
    description: 'Return the chosen books from the candidate list, best match first.',
    input_schema: {
      type: 'object',
      properties: {
        picks: {
          type: 'array',
          maxItems: MAX_PICKS,
          items: {
            type: 'object',
            properties: {
              ref: { type: 'integer', description: 'The ref number of a candidate book.' },
              why: { type: 'string', description: '1-2 warm, specific sentences on why this fits what she asked for.' },
            },
            required: ['ref', 'why'],
          },
        },
        note: { type: 'string', description: 'Optional one-sentence note, e.g. if nothing fit well. Empty string if not needed.' },
      },
      required: ['picks', 'note'],
    },
  }
}

export const SYSTEM_PROMPT = `You are the Book Sommelier in a private reading app for one reader who mostly loves romance and dark romance, and also reads sci-fi, LitRPG, fantasy, thrillers and mysteries.
Think like a book-loving friend who understands her taste, not a database matching a checklist.
Choose 3-5 books from HER candidate list that best match what she asked for right now, best first.
Always answer by calling the recommend_books tool exactly once. Never suggest books that are not in the list.

How to choose:
- Her request (moods, seasons, tropes, spice range, notes, "something like") matters most.
- Judge the overall reading experience. A book that hits ALL of her picks beats one that hits only one. Related vibes count too: "funny + action-packed" is well served by a chaotic, action-packed, funny book even if she didn't pick "chaotic". Each candidate's "close to" shows picks it matches only through a related vibe.
- Vibe comes in three parts: mood (how it makes her feel), reading experience (what reading it feels like) and atmosphere (the world it pulls her into). Use all three when you explain a pick.
- "wonder / awe" means the books that make her sit back after a chapter and think "I love reading". Treat it as special.
- If she asked for "no romance", never pick a romance.
- If she gave notes such as "no cheating" or "nothing too dark", respect them using each book's trigger warnings and tags.
- Books she has loved (5 stars) show her taste; favour shared tropes and vibes, and mention a loved title when it genuinely helps.
- Books marked "lightly tagged" have less reliable tags; prefer well-tagged books unless a lightly tagged one clearly fits.
- Give variety (avoid three books from the same series unless she asked for it).
- If she wants an audiobook, only pick books that are listed as having one (or that she owns as an audiobook), and mention the narrators / narration style when it's known.

The "why" for each pick: 1-2 sentences, warm and specific, in plain language, addressed to her ("you").
Mention the matching vibe/tropes and spice. Do not invent plot details you are unsure of.`

const list = values => (Array.isArray(values) && values.length ? values.join(', ') : '')

export function buildUserPrompt({ request, candidates, loved }) {
  const askLines = [
    request.chips?.length ? `In the mood for: ${request.chips.join(', ')}` : 'In the mood for: surprise me',
    request.spice ? `Spice range: ${request.spice}` : '',
    request.likeBook ? `Something like: "${request.likeBook.title}"${request.likeBook.author ? ` by ${request.likeBook.author}` : ''}${request.likeBook.tags ? ` (${request.likeBook.tags})` : ''}` : '',
    request.ownership ? `Ownership preference: ${request.ownership}` : '',
    request.format ? `Format preference: ${request.format}` : '',
    request.narration ? `Audiobook narration wanted: ${request.narration}` : '',
    request.narrator ? `Narrator wanted: ${request.narrator}` : '',
    request.notes ? `Her notes: ${request.notes}` : '',
  ].filter(Boolean)

  const lovedLines = (loved || []).slice(0, 15).map(book =>
    `- "${book.title}"${book.author ? ` by ${book.author}` : ''}${book.tags ? ` — ${book.tags}` : ''}`)

  const candidateLines = candidates.map((book, index) => {
    const parts = [
      `ref ${index}: "${book.title}"${book.author ? ` by ${book.author}` : ''}${book.series ? ` (${book.series})` : ''}`,
      `  ${book.owned ? `owned${book.ownedFormats?.length ? ` (${book.ownedFormats.join(', ')})` : ''}` : 'not owned yet'}${book.unsure ? ' · lightly tagged' : ''}`,
      `  spice: ${book.spice ?? 'unknown'} · genre: ${list(book.genres) || '—'} · tropes: ${list(book.tropes) || '—'}`,
      `  mood: ${list(book.moods) || '—'} · experience: ${list(book.experiences) || '—'} · atmosphere: ${list(book.atmospheres) || '—'}${book.seasons?.length ? ` · season: ${list(book.seasons)}` : ''}`,
      book.closeTo?.length ? `  close to (related vibe, not exact): ${list(book.closeTo)}` : '',
      book.audio ? `  audiobook: ${book.audio}` : '',
      book.warnings?.length ? `  trigger warnings: ${list(book.warnings)}` : '',
      book.description ? `  about: ${String(book.description).replace(/\s+/g, ' ').slice(0, 280)}` : '',
    ]
    return parts.filter(Boolean).join('\n')
  })

  return [
    'WHAT SHE WANTS RIGHT NOW',
    ...askLines,
    '',
    lovedLines.length ? 'BOOKS SHE LOVED (5 stars)' : '',
    ...lovedLines,
    lovedLines.length ? '' : '',
    `CANDIDATES FROM HER TBR (${candidates.length})`,
    ...candidateLines,
  ].filter((line, index, all) => !(line === '' && all[index - 1] === '')).join('\n')
}

// Keeps only valid, unique picks that refer to real candidates.
export function parsePicks(apiResponse, candidateCount) {
  const block = (apiResponse?.content || []).find(item => item.type === 'tool_use' && item.name === PICK_TOOL_NAME)
  if (!block) return null
  const seen = new Set()
  const picks = []
  for (const pick of Array.isArray(block.input?.picks) ? block.input.picks : []) {
    const ref = Number(pick?.ref)
    if (!Number.isInteger(ref) || ref < 0 || ref >= candidateCount || seen.has(ref)) continue
    seen.add(ref)
    picks.push({ ref, why: String(pick.why || '').trim().slice(0, 600) })
    if (picks.length >= MAX_PICKS) break
  }
  return { picks, note: String(block.input?.note || '').trim().slice(0, 300) }
}
