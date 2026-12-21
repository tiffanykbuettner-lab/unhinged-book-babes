// The Book Cellar — the tag list the Sommelier uses.
// Shared by the app (to show tags) and the server (to tell the AI which tags it may use).
// To add or rename a tag, edit it here; the AI can only ever use tags on this list.

export const TAG_VOCABULARY = {
  genre: [
    'dark romance', 'romantasy', 'contemporary romance', 'romcom', 'sports romance', 'mafia romance',
    'paranormal romance', 'why choose / reverse harem', 'monster romance', 'romance',
    'fantasy', 'LitRPG / progression fantasy', 'science fiction', 'space opera', 'dystopian / post-apocalyptic',
    'thriller', 'psychological thriller', 'mystery / whodunit', 'crime', 'horror',
    // Not a genre exactly: no romantic storyline at all (so the Sommelier can find "no romance" reads)
    'no romance',
  ],
  trope: [
    // Romance
    'enemies to lovers', 'friends to lovers', 'second chance', 'forced proximity', 'fake dating',
    'grumpy / sunshine', 'hockey', 'sports', 'morally gray hero', 'villain gets the girl', 'touch her and die',
    'obsessed / possessive', 'stalker', 'captor / captive', 'bully', 'age gap', 'forbidden',
    "brother's best friend", 'bodyguard', 'billionaire', 'single parent', 'small town', 'found family',
    'insta-love', 'fated mates', 'shifters', 'vampires', 'fae', 'dragons', 'academy / college',
    'holiday romance', 'taboo', 'holiday', 'christmas', 'spooky season', 'fall / autumn', 'cowboy / western',
    // Sci-fi, fantasy and LitRPG
    'first contact / aliens', 'space travel', 'AI / robots', 'time travel', 'survival',
    'game world / system', 'chosen one', 'quest', 'heist',
    // Mystery and thriller
    'unreliable narrator', 'serial killer', 'detective / investigator', 'locked room', 'small-town secrets',
    // Anywhere
    'competent / clever hero', 'unlikely friendship',
  ],
  // How does the book make me FEEL?
  mood: ['dark', 'cozy', 'angsty', 'funny / banter', 'swoony', 'hopeful', 'heartwarming', 'wonder / awe'],
  // What does reading this book FEEL like?
  experience: [
    'action-packed', 'fast-paced', 'slow burn', 'intense', 'high-stakes', 'suspenseful', 'twisty', 'immersive',
    'mind-bending', 'emotionally devastating', 'thought-provoking',
  ],
  // What kind of world or overall vibe am I stepping into?
  atmosphere: [
    'gritty', 'whimsical', 'atmospheric', 'eerie / creepy', 'chaotic', 'absurd', 'adventurous', 'epic',
    'dystopian', 'surreal', 'dark academia',
  ],
  season: ['spooky season', 'fall', 'christmas / winter', 'summer / beach'],
  // Audiobooks only. Dual = narrators take turns by chapter; duet = both voice their characters in the same scenes.
  // Set from your Audible data, web lookups and your own edits — never guessed by the tagger.
  narration: ['single narrator', 'dual narration', 'duet narration', 'full cast / dramatized'],
  // Shown as trigger warnings. Never used to hide a book.
  content_warning: [
    'cheating', 'sexual violence on page', 'dubious consent', 'graphic violence', 'abuse', 'self-harm',
    'child or animal death', 'cliffhanger ending', 'unfinished series',
  ],
}

// Every list-type tag key, in display order. Spice is separate (one number).
export const LIST_TAG_KEYS = ['genre', 'trope', 'mood', 'experience', 'atmosphere', 'season', 'content_warning', 'narration']

// The three "vibe" sections, with the question each one answers.
export const VIBE_SECTIONS = [
  { key: 'mood', title: 'Mood', question: 'How does it make you feel?' },
  { key: 'experience', title: 'Reading experience', question: 'What does reading it feel like?' },
  { key: 'atmosphere', title: 'Atmosphere', question: 'What world or vibe are you stepping into?' },
]

// Genres that mean "this is a romance" (used by the "no romance" choice).
export const ROMANCE_GENRES = [
  'dark romance', 'romantasy', 'contemporary romance', 'romcom', 'sports romance', 'mafia romance',
  'paranormal romance', 'why choose / reverse harem', 'monster romance', 'romance',
]

export const SPICE_LABELS = {
  0: 'Closed door',
  1: 'Kissing',
  2: 'Mild',
  3: 'Open door',
  4: 'Spicy',
  5: 'Very explicit "smut"',
}

// Fixed tag sources (created by the 2a database update)
export const AI_TAG_SOURCE_ID = '5e1ec7ed-0000-4000-8000-00000000a1a1'
export const MY_TAG_SOURCE_ID = '5e1ec7ed-0000-4000-8000-00000000b2b2'
// Narration tags from your Audible data and web lookups (kept when a book is re-tagged)
export const AUDIO_TAG_SOURCE_ID = '5e1ec7ed-0000-4000-8000-00000000c3c3'

// Saved in place of an empty list when you clear a tag type, so the AI's
// version doesn't come back. Never shown in the app.
export const NO_TAGS_MARKER = '(none)'
