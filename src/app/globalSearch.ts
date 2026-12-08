import { createScanSearch } from '@dajiaohuang/orbcraft/content'
import type { SearchEntry } from './searchEntries'

// The site's search matches the whole query, white space included, as one lower-cased phrase
// inside the label or the joined terms, and lists matches in entry order. A scan search splits
// a query at white space, so phrase mode shifts each white-space character into a private-use
// plane first and the fold shifts it back: the scan then sees one word, the phrase.
const SHIFT = 0xF0000
const shifted = /[\u{F0000}-\u{FFFFD}]/gu
const toPhrase = (query: string) => query.replace(/\s/g, space => String.fromCodePoint(SHIFT + space.codePointAt(0)!))
const lowerCase = (text: string) => text.replace(shifted, char => String.fromCodePoint(char.codePointAt(0)! - SHIFT)).toLowerCase()

/**
 * Word mode (off unless `localStorage['solar-atlas-search'] === 'words'`) uses the library's own
 * rules instead: every query word anywhere, accents and compatibility forms folded, best match first.
 */
export function wordSearchEnabled() {
  try { return localStorage.getItem('solar-atlas-search') === 'words' } catch { return false }
}

export function createGlobalSearch(entries: readonly SearchEntry[], words = wordSearchEnabled()) {
  const scan = createScanSearch(entries.map(entry => ({ ref: entry.id, fields: { name: entry.label, body: entry.terms.join(' ') } })),
    words ? {} : { fold: lowerCase })
  return (query: string, limit: number): SearchEntry[] => {
    const trimmed = query.trim()
    if (!trimmed) return []
    if (words) return scan.search(trimmed, { limit }).map(hit => entries[hit.index])
    return scan.search(toPhrase(trimmed), { limit: Infinity }).sort((a, b) => a.index - b.index).slice(0, limit).map(hit => entries[hit.index])
  }
}
