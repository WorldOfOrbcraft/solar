import { useEffect, useMemo, useRef, useState } from 'react'
import type { ContentPack } from '@dajiaohuang/orbcraft/content'
import { useI18n } from '../i18n/context'
import { catalogActions, catalogStore } from '../state/catalog-store'
import { uiActions } from '../state/ui-store'
import { availabilityAttributes, routeAvailability } from '../lib/productAvailability'
import { availabilityActions } from '../state/availability-store'
import { searchEntries, type SearchEntry } from './searchEntries'
import { createGlobalSearch } from './globalSearch'

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const { language, t } = useI18n()
  const featuredEntries = catalogStore.useStore(state => state.manifest?.featured)
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  // Timeline events and IAU features come from the content pack outline (names, titles,
  // participants and places; no evidence), which loads only once the palette opens.
  const [pack, setPack] = useState<ContentPack>()
  useEffect(() => {
    let active = true
    void import('../content/solarPack').then(module => module.loadSolarOutline()).then(loaded => { if (active) setPack(loaded) }, () => undefined)
    return () => { active = false }
  }, [])
  const dialogRef = useRef<HTMLElement | null>(null)
  const resultsRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusFrame = window.requestAnimationFrame(() => inputRef.current?.focus())
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') { event.preventDefault(); onClose(); return }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')]
        .filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0)
      if (!focusable.length) return
      const first = focusable[0], last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.cancelAnimationFrame(focusFrame)
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [onClose])

  const allResults = useMemo(() => searchEntries({ language, t, featured: featuredEntries, pack }), [featuredEntries, language, t, pack])
  const search = useMemo(() => createGlobalSearch(allResults), [allResults])

  const normalized = query.trim().toLowerCase()
  const results = normalized
    ? search(query, 12)
    : allResults.filter((result) => (result.id.startsWith('route:') && result.id !== 'route:home') || result.id.startsWith('story:')).slice(0, 12)
  const visibleResults: SearchEntry[] = normalized ? [...results, {
    id: 'action:catalog-search', icon: '⌘', label: `${t('searchCatalogFor')} “${query.trim()}”`,
    detail: t('searchCatalogDescription'), terms: [], availability: routeAvailability('catalog'),
    action: () => { catalogActions.patchFilters({ query: query.trim() }); uiActions.navigate('catalog') },
  }] : results
  const activeIndex = visibleResults.findIndex(result => result.id === activeId)

  useEffect(() => {
    if (activeIndex >= 0) resultsRef.current?.children[activeIndex]?.scrollIntoView({ block: 'nearest' })
    else if (resultsRef.current) resultsRef.current.scrollTop = 0
  }, [activeIndex, normalized])

  function choose(result: SearchEntry) {
    onClose()
    if (availabilityActions.require(result.availability)) result.action()
  }

  function openResultFromInput(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return
    if (!visibleResults.length) return
    event.preventDefault()
    if (event.key === 'Enter') choose(visibleResults[Math.max(0, activeIndex)])
    else {
      const nextIndex = activeIndex < 0 ? (event.key === 'ArrowUp' ? visibleResults.length - 1 : 0)
        : (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + visibleResults.length) % visibleResults.length
      setActiveId(visibleResults[nextIndex].id)
    }
  }

  return <div className="command-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section ref={dialogRef} className="command-palette glass-panel" role="dialog" aria-modal="true" aria-labelledby="command-title">
      <header><span id="command-title">{t('globalSearch')}</span><div><kbd>Esc</kbd><button aria-label={t('dismiss')} onClick={onClose}>×</button></div></header>
      <label><span className="oc-sr-only">{t('globalSearch')}</span><i aria-hidden="true">⌕</i><input ref={inputRef} type="search" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="command-results" aria-activedescendant={activeIndex < 0 ? undefined : `command-result-${activeIndex}`} value={query} onChange={(event) => { setQuery(event.target.value); setActiveId(null) }} onKeyDown={openResultFromInput} placeholder={t('globalSearchPlaceholder')} /></label>
      <div id="command-results" ref={resultsRef} className="command-results" role="listbox" aria-label={t('searchResults')}>
        {visibleResults.map((result, index) => <button id={`command-result-${index}`} role="option" tabIndex={-1} aria-selected={index === activeIndex} {...availabilityAttributes(result.availability)} className={result.id === 'action:catalog-search' ? 'command-catalog-fallback' : undefined} key={result.id} onMouseDown={event => event.preventDefault()} onClick={() => choose(result)}><em aria-hidden="true">{result.icon}</em><span><strong>{result.label}{!result.availability.available && <small className="full-version-badge">{t('fullVersion')}</small>}</strong><small>{result.detail}</small></span><b aria-hidden="true">↗</b></button>)}
      </div>
      <footer>{t('searchKeyboardHint')}</footer>
    </section>
  </div>
}
