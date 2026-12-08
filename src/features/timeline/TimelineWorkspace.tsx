import { useEffect, useMemo, useRef, useState } from 'react'
import {
  earthTimeSystem, indexClaims, indexEntities, localized, portalEndpoints,
  type ContentEvent, type ContentPack,
} from '@dajiaohuang/orbcraft/content'
import { Datings, EvidenceList, RelationList, TimeAxis } from '@dajiaohuang/orbcraft/react/content'
import { SOLAR_PACK_URL, useSolarItems, useSolarOutline } from '../../content/solarPack'
import { solarRegistry } from '../../content/solarWorld'
import { DEFAULT_SELECTED_IDS } from '../../state/selection-store'
import { encodeUrlState } from '../../lib/urlState'
import { useI18n } from '../../i18n/context'
import { uiActions, uiStore } from '../../state/ui-store'
import './timeline.css'

const colors: Record<string, string> = {
  discovery: '#f4c278', launch: '#9bb1ff', arrival: '#8ddfcd', flyby: '#75c7f8', landing: '#f7a8b8',
  entry: '#c9a7ff', impact: '#ff9e7a', 'sample-return': '#b8e986', end: '#a7b3c2',
}
const DEFAULT_EVENT = 'apollo-landing'

export function TimelineWorkspace() {
  const { language, t } = useI18n()
  const zh = language === 'zh'
  // The outline draws the list and the axis; evidence comes from the full items (below).
  const { pack, failed } = useSolarOutline()

  return <div className="workspace-page timeline-workspace">
    <header className="timeline-header">
      <div>
        <h1>{zh ? '太阳系探索时间线' : 'Solar System Timeline'}</h1>
        <p>{zh ? '按日期浏览有来源的发现、发射、飞掠、入轨、着陆与任务结束记录。' : 'Explore sourced discoveries, launches, flybys, orbit insertions, landings and mission ends by date.'}</p>
      </div>
      <div className="timeline-header-actions">
        <a className="quiet-button" href={SOLAR_PACK_URL} download>{zh ? '下载内容包' : 'Download content pack'}</a>
        <button className="quiet-button" onClick={() => uiActions.navigate('data')}>{zh ? '数据与校验和' : 'Data and checksums'}</button>
      </div>
    </header>
    {pack?.events?.length ? <TimelineContent pack={pack} events={pack.events} />
      : failed || pack ? <p role="alert">{zh ? '无法读取太阳系内容包。' : 'Unable to load the Solar System content pack.'}</p>
        : <p role="status">{t('loading')}</p>}
  </div>
}

/** Julian date at 12:00 UTC of an ISO calendar day (proleptic Gregorian). */
const noonJd = (day: string) => Date.parse(`${day}T12:00:00Z`) / 86_400_000 + 2_440_587.5

function TimelineContent({ pack, events: allEvents }: { pack: ContentPack; events: ContentEvent[] }) {
  const { language } = useI18n()
  const zh = language === 'zh'
  const entityIndex = useMemo(() => indexEntities(pack.entities ?? [], pack.relations), [pack])
  // Bodies the deck renders are exactly the pack's bodies with a sphere frame of the same id
  // (asserted by scripts/export-solar-pack.mjs), so the page needs no body registry.
  const deckBodies = useMemo(() => new Set((pack.frames ?? []).filter(frame => frame.shape === 'sphere').map(frame => frame.id)), [pack])
  const sorted = useMemo(() => [...allEvents].sort((a, b) => b.time.older - a.time.older), [allEvents])
  const targetOf = (event: ContentEvent) => event.participants?.find(participant => participant.role === 'target')?.ref
  const entityName = (ref: string | undefined) => (ref && localized(entityIndex.byRef.get(ref)?.name, language)) || ref || ''

  const [kind, setKind] = useState('')
  const [target, setTarget] = useState('')
  const [query, setQuery] = useState('')
  const kinds = useMemo(() => [...new Set(sorted.map(event => event.kind))], [sorted])
  const targets = useMemo(() => [...new Set(sorted.map(targetOf).filter((ref): ref is string => !!ref))]
    .sort((a, b) => entityName(a).localeCompare(entityName(b), language)), [sorted, language]) // eslint-disable-line react-hooks/exhaustive-deps
  const events = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return sorted.filter(event => (!kind || event.kind === kind) && (!target || targetOf(event) === target)
      && (!needle || [event.title.en, event.title.zh, event.time.dates?.older, ...(event.participants ?? []).map(participant => entityName(participant.ref))]
        .some(text => text?.toLowerCase().includes(needle))))
  }, [sorted, kind, target, query, language]) // eslint-disable-line react-hooks/exhaustive-deps

  const limits = useMemo(() => ({
    older: Math.max(...sorted.map(event => event.time.older)) + 5,
    younger: Math.min(...sorted.map(event => event.time.younger)) - 5,
  }), [sorted])
  const [window, setWindow] = useState(limits)
  const urlEvent = uiStore.useStore(state => state.timelineEvent)
  const selected = sorted.find(event => event.id === urlEvent) ?? sorted.find(event => event.id === DEFAULT_EVENT) ?? sorted[0]
  const [selectedEntity, setSelectedEntity] = useState<string>()
  const [cursor, setCursor] = useState<number>()
  const [width, setWidth] = useState(0)
  const axisHost = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = axisHost.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const markers = useMemo(() => events.map(event => ({
    id: event.id, older: event.time.older, younger: event.time.younger, lane: event.kind,
    label: localized(event.title, language), color: colors[event.kind],
  })), [events, language])
  const lanes = [...new Set(markers.map(marker => marker.lane))]
  const participantRefs = selected.participants?.map(participant => participant.ref) ?? []
  const entityRef = selectedEntity ?? participantRefs.find(ref => entityIndex.byRef.get(ref)?.type === 'mission') ?? participantRefs[0]
  const entity = entityIndex.byRef.get(entityRef)
  const transfers = (pack.dispersals ?? []).filter(dispersal => participantRefs.includes(dispersal.subject))
  const endpoints = portalEndpoints(transfers, selected.time.younger)
  // Outline items carry no claims ("not carried", not "none"): the evidence and datings are
  // read from the full event, entity and legs once their chunks are in.
  const items = useSolarItems(pack, [selected.ref, ...(entity ? [entity.ref] : []), ...transfers.map(dispersal => dispersal.ref)])
  const full = items.pack
  const claimIndex = useMemo(() => full && indexClaims(full.claims, full.sources), [full])
  const fullSelected = full?.events?.find(event => event.id === selected.id)
  const fullEntity = entity && full?.entities?.find(item => item.ref === entity.ref)
  const fullEndpoints = full && portalEndpoints((full.dispersals ?? []).filter(dispersal => participantRefs.includes(dispersal.subject)), selected.time.younger)
  const evidence = fullSelected ? [...new Set([...fullSelected.claims, ...(fullEntity?.claims ?? []), ...(fullEndpoints ?? []).flatMap(({ leg }) => leg.claims)])] : []

  // Opening the event in the Observation Deck: noon UTC of the event day, focused on the
  // target when the deck renders that body.
  const day = selected.time.dates?.older
  const targetId = entityIndex.byRef.get(targetOf(selected) ?? '')?.id
  const deckBody = targetId && deckBodies.has(targetId) ? targetId : undefined
  const deckHref = day && /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? `${import.meta.env.BASE_URL}?${encodeUrlState({ route: 'explorer', jd: noonJd(day), focused: deckBody, bodies: deckBody ? [...new Set([...DEFAULT_SELECTED_IDS, deckBody])] : undefined })}`
    : undefined

  // Dragging the axis updates the cursor many times a second; the list and the
  // evidence panel do not depend on it, so they are rendered once per selection.
  const eventList = useMemo(() => <ol>{events.map(event => <li key={event.id}>
    <button className="timeline-event" aria-pressed={event.id === selected.id} onClick={() => selectEvent(event)}>
      <time dateTime={event.time.dates?.older}>{event.time.dates?.older}</time>
      <span><i className="timeline-kind-dot" style={{ background: colors[event.kind] }} aria-hidden="true" />{localized(event.title, language)}</span>
    </button>
  </li>)}</ol>, [events, selected.id, language]) // eslint-disable-line react-hooks/exhaustive-deps
  const evidenceKey = evidence.join('|')
  const evidencePanel = useMemo(() => claimIndex
    ? <EvidenceList claimIds={evidenceKey.split('|').filter(Boolean)} index={claimIndex} language={language} />
    : <p className="muted-copy" role={items.failed ? 'alert' : 'status'}>{items.failed ? (zh ? '无法读取证据。' : 'Unable to load the evidence.') : (zh ? '正在读取证据…' : 'Loading evidence…')}</p>,
  [evidenceKey, claimIndex, language, items.failed, zh])

  function selectEvent(event: ContentEvent) {
    uiActions.setTimelineEvent(event.id)
    setSelectedEntity(undefined)
    setCursor(event.time.older)
    if (event.time.older > window.older || event.time.younger < window.younger) setWindow(limits)
  }

  return <>
    <section className="timeline-axis glass-panel" aria-label={zh ? '日期轴' : 'Date axis'}>
      <div className="timeline-axis-layout">
        <div aria-hidden="true" className="timeline-lanes">{lanes.map(lane => <div key={lane} style={{ color: colors[lane] }}>{localized(solarRegistry.eventKinds.get(lane)?.label, language)}</div>)}</div>
        <div ref={axisHost} className="timeline-axis-svg">
          {width > 0 && <TimeAxis window={window} limits={limits} onWindowChange={setWindow} width={width} laneHeight={24}
            axis={pack.timeAxis} language={language} cursor={cursor ?? selected.time.older} onCursorChange={setCursor}
            markers={markers} selectedMarker={selected.id} ariaLabel={zh ? '可缩放日期轴' : 'Zoomable date axis'}
            onMarkerSelect={id => { const event = sorted.find(item => item.id === id); if (event) selectEvent(event) }} />}
        </div>
      </div>
      <button className="quiet-button" onClick={() => setWindow(limits)}>{zh ? '重置时间范围' : 'Reset timeline range'}</button>
    </section>
    <div className="timeline-columns">
      <section className="timeline-events glass-panel" aria-labelledby="timeline-events-heading">
        <h2 id="timeline-events-heading">{zh ? '事件' : 'Events'}</h2>
        <div className="timeline-filters" role="search">
          <label className="field"><span>{zh ? '搜索' : 'Search'}</span>
            <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={zh ? '任务、天体或日期' : 'Mission, body or date'} /></label>
          <label className="field"><span>{zh ? '类型' : 'Kind'}</span>
            <select value={kind} onChange={event => setKind(event.target.value)}>
              <option value="">{zh ? '全部类型' : 'All kinds'}</option>
              {kinds.map(item => <option key={item} value={item}>{localized(solarRegistry.eventKinds.get(item)?.label, language) || item}</option>)}
            </select></label>
          <label className="field"><span>{zh ? '目标天体' : 'Target'}</span>
            <select value={target} onChange={event => setTarget(event.target.value)}>
              <option value="">{zh ? '全部天体' : 'All bodies'}</option>
              {targets.map(ref => <option key={ref} value={ref}>{entityName(ref)}</option>)}
            </select></label>
        </div>
        <p className="timeline-count" role="status" aria-live="polite">{zh ? `显示 ${events.length} / ${sorted.length} 条` : `Showing ${events.length} of ${sorted.length}`}</p>
        {eventList}
      </section>
      <section className="timeline-detail glass-panel" aria-labelledby="timeline-detail-heading">
        <h2 id="timeline-detail-heading">{localized(selected.title, language)}</h2>
        <p className="timeline-kind">{localized(solarRegistry.eventKinds.get(selected.kind)?.label, language)}{targetOf(selected) ? ` · ${entityName(targetOf(selected))}` : ''}</p>
        <Datings time={selected.time} datings={fullSelected?.datings} system={pack.timeAxis ?? earthTimeSystem} language={language} />
        {deckHref && <p><a className="secondary-button" href={deckHref}>{zh ? '在观测台中打开这一天' : 'Open this day in the Observation Deck'}</a>
          <span className="fine-print"> {zh ? '（UTC 正午；星历覆盖范围之外使用近似轨道）' : '(12:00 UTC; outside ephemeris coverage the deck uses approximate orbits)'}</span></p>}
        {endpoints.length > 0 && <section>
          <h3>{zh ? '跨天体航段端点' : 'Interbody leg endpoints'}</h3>
          <ul>{endpoints.map(({ dispersal, leg }) => <li key={`${dispersal.id}/${leg.id}`}>{localized(leg.from.label, language)} → {localized(leg.to.label, language)}</li>)}</ul>
        </section>}
        {entity && <section>
          <h3>{zh ? '关联条目' : 'Related entries'}</h3>
          <div className="timeline-participants">{participantRefs.map(ref => <button key={ref} className="quiet-button"
            aria-pressed={ref === entityRef} onClick={() => setSelectedEntity(ref)}>{entityName(ref)}</button>)}</div>
          <h4>{entityName(entity.ref)}</h4>
          <RelationList index={entityIndex} entity={entity.ref} registry={solarRegistry} language={language} />
        </section>}
        <section>
          <h3>{zh ? '证据' : 'Evidence'}</h3>
          {evidencePanel}
        </section>
      </section>
    </div>
  </>
}
