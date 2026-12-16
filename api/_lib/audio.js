// Audiobook details lookup (does an audiobook exist, who narrates, what style), using Claude + web search.
import { TAG_VOCABULARY } from '../../src/lib/tagVocabulary.js'

export const AUDIO_TOOL_NAME = 'save_audiobook_details'
export const NARRATION = TAG_VOCABULARY.narration

export function audioTool() {
  return {
    name: AUDIO_TOOL_NAME,
    description: 'Save what you found about each book\'s English audiobook.',
    input_schema: {
      type: 'object',
      properties: {
        books: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              ref: { type: 'integer' },
              audiobook: { type: 'string', enum: ['available', 'none', 'unknown'], description: 'available = an English audiobook is out now; none = no audiobook (or not released yet); unknown = could not tell.' },
              narrators: { type: 'array', items: { type: 'string' }, description: 'Narrator names, as listed on Audible or the publisher page. Empty if unknown.' },
              narration: { type: 'string', enum: [...NARRATION, 'unknown'], description: 'single narrator; dual narration (narrators alternate by chapter/POV); duet narration (both narrators voice their characters within the same scenes); full cast / dramatized (many narrators, sound effects, e.g. GraphicAudio). unknown if not stated anywhere you found.' },
              note: { type: 'string', description: 'Very short source note, e.g. "Audible listing" or "publisher page says duet".' },
            },
            required: ['ref', 'audiobook', 'narrators', 'narration', 'note'],
          },
        },
      },
      required: ['books'],
    },
  }
}

export const AUDIO_PROMPT = `You look up audiobook details for books in a private reading app.
For each book, search the web (Audible, publisher or narrator pages, romance.io, Goodreads) and decide:
- audiobook: is an English audiobook available now? ("none" if there isn't one or it's only announced)
- narrators: the narrator names
- narration style:
  * "dual narration" = two narrators taking turns by chapter/POV
  * "duet narration" = both narrators voice their own characters within the same scenes (often called "duet" in listings)
  * "full cast / dramatized" = many voices or a dramatized production
  * "single narrator" = one narrator
  Use "unknown" rather than guessing. Two narrators alone does NOT tell you dual vs duet — only say duet if a source says so.
Be efficient: one or two searches per book is usually enough. Always finish by calling save_audiobook_details once with every book.`

export function buildAudioPrompt(books) {
  return 'Books:\n' + books.map((book, index) =>
    `ref ${index}: "${book.title}"${book.author ? ` by ${book.author}` : ''}${book.series ? ` (${book.series})` : ''}${book.narrators?.length ? ` — narrators already known: ${book.narrators.join(', ')}` : ''}`).join('\n')
}

export function parseAudioResponse(apiResponse, books) {
  const block = (apiResponse?.content || []).find(item => item.type === 'tool_use' && item.name === AUDIO_TOOL_NAME)
  const answers = new Map()
  for (const answer of Array.isArray(block?.input?.books) ? block.input.books : []) {
    const ref = Number(answer?.ref)
    if (!Number.isInteger(ref) || ref < 0 || ref >= books.length || answers.has(ref)) continue
    answers.set(ref, {
      audiobook: ['available', 'none'].includes(answer.audiobook) ? answer.audiobook : null,
      narrators: (Array.isArray(answer.narrators) ? answer.narrators : []).map(name => String(name).trim()).filter(Boolean).slice(0, 8),
      narration: NARRATION.includes(answer.narration) ? answer.narration : null,
      note: String(answer.note || '').slice(0, 200),
    })
  }
  return { found: Boolean(block), answers }
}
