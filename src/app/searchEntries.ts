import type { ContentPack } from '@dajiaohuang/orbcraft/content'
import storiesData from '../content/stories/stories.json'
import type { Story } from '../content/stories/types'
import { majorBodies } from '../data/majorBodies'
import { satelliteSearchTerms } from '../data/satelliteIdentities'
import { bodyDisplayName } from '../lib/bodyNames'
import { catalogActions } from '../state/catalog-store'
import { selectionActions } from '../state/selection-store'
import { uiActions, type AppRoute } from '../state/ui-store'
import { routeAvailability, bodyAvailability, storyAvailability, type Availability } from '../lib/productAvailability'
import type { AsteroidManifest } from '../types'
import type { I18nValue } from '../i18n/context'

export type SearchEntry = {
  id: string
  icon: string
  label: string
  detail: string
  /** Texts a query is matched against besides the label, in the order they are joined. */
  terms: string[]
  /** Other names of the item that rank like its label in word mode (a body's name in the other language). */
  aliases?: string[]
  availability: Availability
  action: () => void
}

const stories = storiesData as Story[]

/** Every item of the global search, in the order results are listed. */
export function searchEntries({ language, t, featured, pack }: {
  language: I18nValue['language']
  t: I18nValue['t']
  featured: AsteroidManifest['featured'] | undefined
  pack: ContentPack | undefined
}): SearchEntry[] {
  const routeSpecs: Array<[AppRoute, string, string, string]> = [
    ['home', '☉', t('home'), t('homeIntro')], ['explorer', '◉', t('explorer'), t('searchExplorerDescription')],
    ['catalog', '⌘', t('catalog'), t('searchCatalogDescription')], ['elements', '∷', t('elements'), t('searchElementsDescription')],
    ['events', '⌁', t('events'), t('searchEventsDescription')], ['mission', '↗', t('mission'), t('searchMissionDescription')],
    ['stories', '◇', t('stories'), t('storiesDescription')], ['about', 'ⓘ', t('about'), t('searchEvidenceDescription')],
    ['timeline', '⏱', t('timeline'), language === 'zh' ? '有来源的发现与任务事件' : 'Sourced discoveries and mission events'],
    ['compare', '⇆', t('compare'), language === 'zh' ? '并排比较带出处的天体参数' : 'Cited body parameters side by side'],
    ['data', '⤓', t('data'), language === 'zh' ? '内容包与 CSV 下载及 SHA-256 校验和' : 'Content pack and CSV downloads with SHA-256 checksums'],
  ]
  const routes = routeSpecs.map(([route, icon, label, detail]) => ({
    id: `route:${route}`, icon, label, detail, terms: [route, label, detail],
    availability: routeAvailability(route),
    action: () => uiActions.navigate(route),
  }))
  const bodies = majorBodies.map((body) => ({
    id: `body:${body.id}`, icon: '●', label: bodyDisplayName(body, language), detail: `${t('objectResult')} · ${body.kind}`,
    terms: [body.id, body.name, bodyDisplayName(body, 'en'), body.kind, satelliteSearchTerms(body)],
    // Not a name that starts with a number: a designation ("52872 Okyrhoe") would outrank the moon
    // whose label holds that number as a word.
    aliases: [bodyDisplayName(body, language === 'zh' ? 'en' : 'zh')].filter(name => !/^\d/.test(name)),
    availability: bodyAvailability(body.id),
    action: () => {
      selectionActions.setSelectedIds([...new Set([...majorBodies.filter((item) => item.id !== 'sun' && ['earth', 'mars'].includes(item.id)).map((item) => item.id), body.id])].filter((id) => id !== 'sun'))
      selectionActions.focus(body.id)
      uiActions.navigate('explorer')
    },
  }))
  const storyResults = stories.map((story) => ({
    id: `story:${story.id}`, icon: '◇', label: story.title[language], detail: `${t('storyResult')} · ${story.summary[language]}`,
    terms: [story.id, story.title.en, story.title.zh, story.summary.en, story.summary.zh],
    availability: storyAvailability(story.id),
    action: () => { uiActions.selectStory(story.id, 0); uiActions.navigate('stories') },
  }))
  const glossary = stories.flatMap((story) => (story.glossary ?? []).map((entry) => ({
    id: `term:${story.id}:${entry.term.en}`, icon: '≡', label: entry.term[language], detail: `${t('termResult')} · ${entry.definition[language]}`,
    terms: [entry.term.en, entry.term.zh, entry.definition.en, entry.definition.zh],
    availability: storyAvailability(story.id),
    action: () => { uiActions.selectStory(story.id, 0); uiActions.navigate('stories') },
  })))
  const featuredResults = (featured ?? []).map((entry) => ({
    id: `catalog:${entry.id}`, icon: '◆', label: entry.label, detail: `${t('catalogResult')} · ${entry.orbitClassCode}`,
    terms: [entry.label, entry.shortLabel, entry.searchKey, String(entry.permanentNumber ?? ''), entry.orbitClassCode],
    availability: routeAvailability('catalog'),
    action: () => { catalogActions.patchFilters({ query: entry.permanentNumber ? String(entry.permanentNumber) : entry.label }); uiActions.navigate('catalog') },
  }))
  const entityNames = new Map((pack?.entities ?? []).map(entity => [entity.ref, entity.name]))
  const timelineEvents = (pack?.events ?? []).map(event => {
    const names = (event.participants ?? []).map(participant => entityNames.get(participant.ref))
    return {
      id: `event:${event.id}`, icon: '⏱', label: event.title[language] ?? event.title.en ?? event.id,
      detail: `${language === 'zh' ? '时间线事件' : 'Timeline event'} · ${event.time.dates?.older ?? ''}`,
      terms: [event.id, event.title.en ?? '', event.title.zh ?? '', event.time.dates?.older ?? '', event.kind, names.map(name => `${name?.en ?? ''} ${name?.zh ?? ''}`).join(' ')],
      availability: routeAvailability('timeline'),
      action: () => { uiActions.setTimelineEvent(event.id); uiActions.navigate('timeline') },
    }
  })
  const features = (pack?.entities ?? []).flatMap(entity => {
    const body = entity.type === 'feature' ? majorBodies.find(item => item.id === entity.places?.[0]?.frame) : undefined
    if (!body) return []
    return [{
      id: `feature:${entity.id}`, icon: '⌖', label: entity.name[language] ?? entity.name.en ?? entity.id,
      detail: `${language === 'zh' ? '地表地名' : 'Surface feature'} · ${bodyDisplayName(body, language)}`,
      terms: [entity.name.en ?? '', entity.name.zh ?? '', body.name, bodyDisplayName(body, 'en')],
      availability: bodyAvailability(body.id),
      action: () => {
        selectionActions.setSelectedIds([...new Set(['earth', body.id])])
        selectionActions.focus(body.id)
        uiActions.navigate('explorer')
      },
    }]
  })
  return [...routes, ...storyResults, ...bodies, ...featuredResults, ...timelineEvents, ...features, ...glossary]
}
