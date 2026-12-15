import { lazy, memo, Suspense, type ComponentType } from 'react'
import { useI18n } from '../i18n/context'
import type { AppRoute } from '../state/ui-store'
import { WorkspaceErrorBoundary } from './WorkspaceErrorBoundary'
import { StateMessage } from '@dajiaohuang/orbcraft/react/ui'

function lazyNamed<T extends Record<string, ComponentType>>(loader: () => Promise<T>, name: keyof T) {
  return lazy(async () => ({ default: (await loader())[name] }))
}
const ExplorerWorkspace = lazyNamed(() => import('../features/explorer/ExplorerWorkspace'), 'ExplorerWorkspace')
const CatalogWorkspace = lazyNamed(() => import('../features/catalog/CatalogWorkspace'), 'CatalogWorkspace')
const ElementSpaceWorkspace = lazyNamed(() => import('../features/element-space/ElementSpaceWorkspace'), 'ElementSpaceWorkspace')
const EventsWorkspace = lazyNamed(() => import('../features/events/EventsWorkspace'), 'EventsWorkspace')
const TimelineWorkspace = lazyNamed(() => import('../features/timeline/TimelineWorkspace'), 'TimelineWorkspace')
const CompareWorkspace = lazyNamed(() => import('../features/compare/CompareWorkspace'), 'CompareWorkspace')
const DataWorkspace = lazyNamed(() => import('../features/data/DataWorkspace'), 'DataWorkspace')
const MissionWorkspace = lazyNamed(() => import('../features/mission/MissionWorkspace'), 'MissionWorkspace')
const StoriesWorkspace = lazyNamed(() => import('../features/stories/StoriesWorkspace'), 'StoriesWorkspace')
const EvidenceWorkspace = lazyNamed(() => import('../features/about/EvidenceWorkspace'), 'EvidenceWorkspace')

export const AppRouteView = memo(function AppRouteView({ route }: { route: AppRoute }) {
  const { t } = useI18n()
  let View: ComponentType
  switch (route) {
    case 'home': View = ExplorerWorkspace; break
    case 'catalog': View = CatalogWorkspace; break
    case 'elements': View = ElementSpaceWorkspace; break
    case 'events': View = EventsWorkspace; break
    case 'timeline': View = TimelineWorkspace; break
    case 'compare': View = CompareWorkspace; break
    case 'data': View = DataWorkspace; break
    case 'mission': View = MissionWorkspace; break
    case 'stories': View = StoriesWorkspace; break
    case 'about': View = EvidenceWorkspace; break
    case 'explorer':
    default: View = ExplorerWorkspace
  }
  return <WorkspaceErrorBoundary route={route} title={t('workspaceErrorTitle')} description={t('workspaceErrorDescription')} retry={t('retryWorkspace')} home={t('home')}><Suspense fallback={<StateMessage kind="loading" className="route-loading"><i aria-hidden="true" />{t('loading')}</StateMessage>}><View /></Suspense></WorkspaceErrorBoundary>
})
