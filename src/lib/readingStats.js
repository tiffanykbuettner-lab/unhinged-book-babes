// Reading Tracker maths: month shelves, yearly stats, reading mix, streaks and badges.
// Pure functions (no database), so they can be tested.

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const yearOf = date => Number(String(date).slice(0, 4))
const monthOf = date => Number(String(date).slice(5, 7)) - 1
const dayNumber = date => Math.floor(Date.UTC(yearOf(date), monthOf(date), Number(String(date).slice(8, 10))) / 86400000)

// reads: [{ workId, title, author, series, finishedAt: 'YYYY-MM-DD', pages, format, tags }]
export function yearsWithReads(reads, currentYear) {
  return [...new Set([...reads.map(read => yearOf(read.finishedAt)), currentYear])].sort((a, b) => b - a)
}

export function shelvesForYear(reads, year) {
  const shelves = MONTHS.map((name, index) => ({ month: index, name, books: [] }))
  for (const read of reads) if (yearOf(read.finishedAt) === year) shelves[monthOf(read.finishedAt)].books.push(read)
  for (const shelf of shelves) shelf.books.sort((a, b) => a.finishedAt.localeCompare(b.finishedAt) || a.title.localeCompare(b.title))
  return shelves
}

function topCounts(values, limit) {
  const counts = new Map()
  for (const value of values) if (value) counts.set(value, (counts.get(value) || 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, limit)
    .map(([label, count]) => ({ label, count }))
}

const daysInYear = year => (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 366 : 365)

// goal: number or null; today: 'YYYY-MM-DD'
export function yearStats(reads, year, { goal = null, today } = {}) {
  const list = reads.filter(read => yearOf(read.finishedAt) === year)
  const perMonth = MONTHS.map((_, month) => list.filter(read => monthOf(read.finishedAt) === month).length)
  const withPages = list.filter(read => read.pages > 0)
  const pages = withPages.reduce((sum, read) => sum + read.pages, 0)
  const longest = withPages.reduce((best, read) => (!best || read.pages > best.pages ? read : best), null)
  const bestMonthIndex = perMonth.reduce((best, count, index) => (count > perMonth[best] ? index : best), 0)
  const isCurrent = today && yearOf(today) === year
  const monthsElapsed = isCurrent ? monthOf(today) + 1 : 12
  let pace = null
  if (goal) {
    const dayOfYear = isCurrent ? dayNumber(today) - dayNumber(`${year}-01-01`) + 1 : daysInYear(year)
    const expected = Math.round((goal * dayOfYear) / daysInYear(year))
    pace = { goal, done: list.length, expected, difference: list.length - expected, percent: Math.min(100, Math.round((list.length / goal) * 100)), met: list.length >= goal }
  }
  const tagValues = key => list.flatMap(read => read.tags?.[key] || [])
  const spiced = list.filter(read => Number.isFinite(read.tags?.spice_level))
  return {
    year,
    books: list.length,
    pages,
    booksWithPages: withPages.length,
    averagePages: withPages.length ? Math.round(pages / withPages.length) : null,
    perMonth,
    averagePerMonth: Math.round((list.length / monthsElapsed) * 10) / 10,
    bestMonth: list.length ? { name: MONTHS[bestMonthIndex], count: perMonth[bestMonthIndex] } : null,
    longest,
    pace,
    formats: topCounts(list.map(read => read.format || 'unknown'), 6),
    genres: topCounts(tagValues('genre'), 6),
    moods: topCounts(tagValues('mood'), 5),
    experiences: topCounts(tagValues('experience'), 5),
    atmospheres: topCounts(tagValues('atmosphere'), 5),
    tropes: topCounts(tagValues('trope'), 5),
    averageSpice: spiced.length ? Math.round((spiced.reduce((sum, read) => sum + read.tags.spice_level, 0) / spiced.length) * 10) / 10 : null,
    spiceCounts: [0, 1, 2, 3, 4, 5].map(level => spiced.filter(read => read.tags.spice_level === level).length),
    authors: topCounts(list.map(read => read.author), 5),
    series: topCounts(list.map(read => read.series), 5),
  }
}

function runs(keys) {
  const sorted = [...new Set(keys)].sort((a, b) => a - b)
  let longest = 0
  let current = 0
  for (let i = 0; i < sorted.length; i += 1) {
    current = i > 0 && sorted[i] - sorted[i - 1] === 1 ? current + 1 : 1
    if (current > longest) longest = current
  }
  return { sorted, longest }
}

const monthKey = date => yearOf(date) * 12 + monthOf(date)
const weekKey = date => Math.floor((dayNumber(date) + 3) / 7) // weeks start on Monday

// Months in a row (and weeks in a row) with at least one finished book.
export function streaks(reads, today) {
  const months = runs(reads.map(read => monthKey(read.finishedAt)))
  const weeks = runs(reads.map(read => weekKey(read.finishedAt)))
  const currentRun = (info, nowKey) => {
    const set = new Set(info.sorted)
    // This month/week counts if it has a book; if not yet, the streak is still alive from the previous one.
    let key = set.has(nowKey) ? nowKey : nowKey - 1
    let length = 0
    while (set.has(key)) { length += 1; key -= 1 }
    return length
  }
  return {
    monthly: { current: today ? currentRun(months, monthKey(today)) : 0, longest: months.longest },
    weekly: { current: today ? currentRun(weeks, weekKey(today)) : 0, longest: weeks.longest },
  }
}

// Badges: earned ones carry the date they were earned; locked ones show progress.
export function badges(reads, { goals = {}, today } = {}) {
  const sorted = [...reads].sort((a, b) => a.finishedAt.localeCompare(b.finishedAt))
  const list = []
  const add = (id, icon, name, description, earnedAt, progress) => list.push({ id, icon, name, description, earnedAt: earnedAt || null, progress: earnedAt ? null : progress || null })

  for (const [count, icon] of [[1, '🌱'], [10, '📗'], [25, '📚'], [50, '🏅'], [100, '💯'], [250, '🏆'], [500, '👑'], [1000, '🐉']]) {
    add(`books-${count}`, icon, count === 1 ? 'First chapter' : `${count.toLocaleString()} books`, count === 1 ? 'Finished your first tracked book' : `Read ${count.toLocaleString()} books`,
      sorted[count - 1]?.finishedAt, `${Math.min(sorted.length, count).toLocaleString()} / ${count.toLocaleString()}`)
  }

  // Goal crusher: each year a goal was met, dated the day it was met.
  const goalYears = Object.keys(goals).map(Number).sort()
  for (const year of goalYears) {
    const goal = goals[year]
    if (!goal) continue
    const yearReads = sorted.filter(read => yearOf(read.finishedAt) === year)
    const isThisYear = today && yearOf(today) === year
    if (yearReads.length >= goal) add(`goal-${year}`, '🎯', `${year} goal crushed`, `Read ${goal} books in ${year}`, yearReads[goal - 1].finishedAt)
    else if (isThisYear) add(`goal-${year}`, '🎯', `${year} goal`, `Read ${goal} books in ${year}`, null, `${yearReads.length} / ${goal}`)
  }

  // Binge reader: 5 books inside 7 days. Big month: 20 books in one month.
  let binge = null
  for (let i = 4; i < sorted.length && !binge; i += 1) {
    if (dayNumber(sorted[i].finishedAt) - dayNumber(sorted[i - 4].finishedAt) <= 6) binge = sorted[i].finishedAt
  }
  add('binge', '⚡', 'Binge reader', 'Finished 5 books within 7 days', binge, 'Finish 5 books in a week')
  const byMonth = new Map()
  let bigMonth = null
  for (const read of sorted) {
    const key = read.finishedAt.slice(0, 7)
    byMonth.set(key, (byMonth.get(key) || 0) + 1)
    if (!bigMonth && byMonth.get(key) === 20) bigMonth = read.finishedAt
  }
  add('big-month', '🔥', 'Twenty in a month', 'Read 20 books in a single month', bigMonth, `Best month so far: ${Math.max(0, ...byMonth.values())}`)

  // Month streaks
  const longestMonths = runs(sorted.map(read => monthKey(read.finishedAt))).longest
  for (const length of [3, 6, 12, 24]) {
    let earned = null
    let run = 0
    let previous = null
    for (const read of sorted) {
      const key = monthKey(read.finishedAt)
      if (key !== previous) { run = previous !== null && key - previous === 1 ? run + 1 : 1; previous = key }
      if (run >= length && !earned) earned = read.finishedAt
    }
    add(`streak-${length}`, '📅', `${length}-month streak`, `Finished a book every month for ${length} months in a row`, earned, `Longest: ${longestMonths} months`)
  }

  const chunky = sorted.find(read => read.pages >= 600)
  add('chunky', '🧱', 'Doorstopper', 'Read a book with 600+ pages', chunky?.finishedAt, 'Read a 600+ page book')
  const seriesCounts = new Map()
  let devotee = null
  for (const read of sorted) {
    if (!read.series) continue
    seriesCounts.set(read.series, (seriesCounts.get(read.series) || 0) + 1)
    if (!devotee && seriesCounts.get(read.series) === 5) devotee = read.finishedAt
  }
  add('series', '🔗', 'Series devotee', 'Read 5 books from one series', devotee, `Most from one series: ${Math.max(0, ...seriesCounts.values())}`)
  const audio = sorted.filter(read => read.format === 'audiobook')
  add('audio-50', '🎧', 'All ears', 'Finished 50 audiobooks', audio[49]?.finishedAt, `${Math.min(audio.length, 50)} / 50`)
  const spicy = sorted.filter(read => (read.tags?.spice_level ?? -1) >= 4)
  add('spice-25', '🌶️', 'Spice queen', 'Read 25 books rated 4+ spice', spicy[24]?.finishedAt, `${Math.min(spicy.length, 25)} / 25`)
  let explorer = null
  const genresByYear = new Map()
  for (const read of sorted) {
    const year = yearOf(read.finishedAt)
    if (!genresByYear.has(year)) genresByYear.set(year, new Set())
    for (const genre of read.tags?.genre || []) genresByYear.get(year).add(genre)
    if (!explorer && genresByYear.get(year).size >= 8) explorer = read.finishedAt
  }
  add('genres', '🧭', 'Genre explorer', 'Read 8 different genres in one year', explorer, `Most in a year: ${Math.max(0, ...[...genresByYear.values()].map(set => set.size))}`)

  return list
}
