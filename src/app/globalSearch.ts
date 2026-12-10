import { createScanSearch } from '@dajiaohuang/orbcraft/content'
import type { SearchEntry } from './searchEntries'

// The site's search matches the whole query, white space included, as one lower-cased phrase
// inside the label or the joined terms, and lists matches in entry order: a phrase search
// (`phrase: true`) with a lower-casing fold, every hit, sorted back into entry order.
const lowerCase = (text: string) => text.toLowerCase()

/**
 * Word mode, the default since 2026-12-10, uses the library's own rules instead: every query word
 * anywhere, accents and compatibility forms folded, best match first; a body's name in the other
 * language ranks like its label (`alias`). `localStorage['solar-atlas-search'] = 'phrase'` keeps
 * the phrase search; `'words'`, the former opt-in, still selects word mode.
 */
export function wordSearchEnabled() {
  try { return localStorage.getItem('solar-atlas-search') !== 'phrase' } catch { return true }
}

export function createGlobalSearch(entries: readonly SearchEntry[], words = wordSearchEnabled()) {
  const scan = createScanSearch(entries.map(entry => ({ ref: entry.id, fields: words ? { name: entry.label, alias: entry.aliases, body: entry.terms.join(' ') } : { name: entry.label, body: entry.terms.join(' ') } })),
    words ? {} : { fold: lowerCase })
  return (query: string, limit: number): SearchEntry[] => {
    const trimmed = query.trim()
    if (!trimmed) return []
    if (words) return scan.search(trimmed, { limit }).map(hit => entries[hit.index])
    return scan.search(trimmed, { limit: Infinity, phrase: true }).sort((a, b) => a.index - b.index).slice(0, limit).map(hit => entries[hit.index])
  }
}
