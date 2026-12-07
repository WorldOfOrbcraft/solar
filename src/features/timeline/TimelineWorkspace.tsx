import { useEffect, useMemo, useRef, useState } from 'react'
import {
  earthTimeSystem, indexClaims, indexEntities, localized, parseContentPack, portalEndpoints,
  type ContentEvent, type ContentPack,
} from '@dajiaohuang/orbcraft/content'
import { Datings, EvidenceList, RelationList, TimeAxis } from '@dajiaohuang/orbcraft/react/content'
import { fetchVerifiedJson } from '@dajiaohuang/orbcraft/data/verified'
import { solarRegistry } from '../../content/solarWorld'
import { useI18n } from '../../i18n/context'
import './timeline.css'

const packUrl = `${import.meta.env.BASE_URL}packs/solar.json`
const colors: Record<string, string> = {
  discovery: '#f4c278', launch: '#9bb1ff', arrival: '#8ddfcd', flyby: '#75c7f8', landing: '#f7a8b8',
}

export function TimelineWorkspace() {
  const { language, t } = useI18n()
  const zh = language === 'zh'
  const [load, setLoad] = useState<{ pack?: ContentPack; failed?: boolean }>({})
  useEffect(() => {
    const controller = new AbortController()
    void fetchVerifiedJson<ContentPack>({ url: packUrl }, { maximumBytes: 4 * 1024 * 1024, signal: controller.signal })
      .then(pack => {
        if (!controller.signal.aborted) setLoad({ pack: parseContentPack(pack, { registry: solarRegistry }) })
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad({ failed: true })
      })
    return () => controller.abort()
  }, [])

  return <div className="workspace-page timeline-workspace">
    <header className="timeline-header">
      <div>
        <h1>{zh ? '太阳系探索时间线' : 'Solar System Timeline'}</h1>
        <p>{zh ? '按日期浏览有来源的发现、飞掠、入轨和着陆记录。' : 'Explore documented discoveries, flybys, orbit insertions and landings by date.'}</p>
      </div>
      <a className="quiet-button" href={packUrl} download>{zh ? '下载内容包' : 'Download content pack'}</a>
    </header>
    {load.pack?.events?.length ? <TimelineContent pack={load.pack} events={load.pack.events} />
      : load.failed || load.pack ? <p role="alert">{zh ? '无法读取太阳系内容包。' : 'Unable to load the Solar System content pack.'}</p>
        : <p role="status">{t('loading')}</p>}
  </div>
}

function TimelineContent({ pack, events }: { pack: ContentPack; events: ContentEvent[] }) {
  const { language } = useI18n()
  const zh = language === 'zh'
  const entityIndex = useMemo(() => indexEntities(pack.entities ?? [], pack.relations), [pack])
  const claimIndex = useMemo(() => indexClaims(pack.claims, pack.sources), [pack])
  const limits = useMemo(() => ({
    older: Math.max(...events.map(event => event.time.older)) + 5,
    younger: Math.min(...events.map(event => event.time.younger)) - 5,
  }), [events])
  const [window, setWindow] = useState(limits)
  const [selected, setSelected] = useState(events.find(event => event.id === 'apollo-landing') ?? events[0])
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
  const entityName = (ref: string) => localized(entityIndex.byRef.get(ref)?.name, language) || ref
  const transfers = (pack.dispersals ?? []).filter(dispersal => participantRefs.includes(dispersal.subject))
  const endpoints = portalEndpoints(transfers, selected.time.younger)
  const evidence = [...new Set([...selected.claims, ...(entity?.claims ?? []), ...endpoints.flatMap(({ leg }) => leg.claims)])]

  function selectEvent(event: ContentEvent) {
    setSelected(event)
    setSelectedEntity(undefined)
    setCursor(event.time.older)
    if (event.time.older > window.older || event.time.younger < window.younger) setWindow(limits)
  }

  return <>
    <section className="timeline-axis glass-panel" aria-label={zh ? '日期轴' : 'Date axis'}>
      <div className="timeline-axis-layout">
        <div aria-hidden="true" className="timeline-lanes">{lanes.map(kind => <div key={kind} style={{ color: colors[kind] }}>{localized(solarRegistry.eventKinds.get(kind)?.label, language)}</div>)}</div>
        <div ref={axisHost} className="timeline-axis-svg">
          {width > 0 && <TimeAxis window={window} limits={limits} onWindowChange={setWindow} width={width} laneHeight={24}
            axis={pack.timeAxis} language={language} cursor={cursor ?? selected.time.older} onCursorChange={setCursor}
            markers={markers} selectedMarker={selected.id} ariaLabel={zh ? '可缩放日期轴' : 'Zoomable date axis'}
            onMarkerSelect={id => { const event = events.find(item => item.id === id); if (event) selectEvent(event) }} />}
        </div>
      </div>
      <button className="quiet-button" onClick={() => setWindow(limits)}>{zh ? '重置时间范围' : 'Reset timeline range'}</button>
    </section>
    <div className="timeline-columns">
      <section className="timeline-events glass-panel" aria-labelledby="timeline-events-heading">
        <h2 id="timeline-events-heading">{zh ? '事件' : 'Events'}</h2>
        <ol>{events.map(event => <li key={event.id}>
          <button className="timeline-event" aria-pressed={event.id === selected.id} onClick={() => selectEvent(event)}>
            <time dateTime={event.time.dates?.older}>{event.time.dates?.older}</time>
            <span>{localized(event.title, language)}</span>
          </button>
        </li>)}</ol>
      </section>
      <section className="timeline-detail glass-panel" aria-labelledby="timeline-detail-heading">
        <h2 id="timeline-detail-heading">{localized(selected.title, language)}</h2>
        <Datings time={selected.time} datings={selected.datings} system={pack.timeAxis ?? earthTimeSystem} language={language} />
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
          <EvidenceList claimIds={evidence} index={claimIndex} language={language} />
        </section>
      </section>
    </div>
  </>
}
