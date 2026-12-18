
import { lazy, Suspense } from 'react'
import { factUnitLabel, formatFactValue } from '../../content/bodyFacts'
import { useSolarBodies } from '../../content/solarPack'
import { naifFromBodyId } from '../../lib/observedSurface'
import { useI18n } from '../../i18n/context'
import { uiActions, uiStore } from '../../state/ui-store'
import type { SunFromBody } from './SurfaceMap'
import { parameterLabel, referenceIndex } from './referenceData'
import './reference.css'

// The map, its projections and the geodesy load only when a reader opens it.
const SurfaceMap = lazy(() => import('./SurfaceMap').then(module => ({ default: module.SurfaceMap })))

/** Cited physical/orbital parameters and IAU surface features for one body. */
export function ReferenceFacts({ bodyId, bodyName, sunFromBody = null }: { bodyId: string; bodyName?: string; sunFromBody?: SunFromBody | null }) {
  const { language } = useI18n()
  const zh = language === 'zh'
  const surfaceMap = uiStore.useStore(state => state.surfaceMap)
  // The map reads this camera once, when it opens (a shared link's); it reports every camera it comes to rest at.
  const surfaceCamera = uiStore.useStore(state => state.surfaceCamera)
  // Values, sources and features are read from the full items of this body's chunks.
  const { pack, failed } = useSolarBodies([bodyId])
  if (failed) return <p className="muted-copy">{zh ? '无法读取参考数据。' : 'Reference data could not be loaded.'}</p>
  if (!pack) return <p className="muted-copy" role="status">{zh ? '正在读取参考数据…' : 'Loading reference data…'}</p>
  const index = referenceIndex(pack)
  const facts = index.facts(bodyId)
  const features = index.features(bodyId)
  const attributes = index.entities.get(bodyId)?.attributes
  const meanRadius = facts.find(fact => fact.name === 'meanRadius')
  // The triaxial ellipsoid, where the pack cites all three radii and the kind of the gazetteer's latitudes.
  const [axisA, axisB, axisC] = ['ellipsoidRadiusA', 'ellipsoidRadiusB', 'ellipsoidRadiusC'].map(name => facts.find(fact => fact.name === name))
  const latitudeKind = attributes?.gazetteerLatitude
  const ellipsoid = axisA && axisB && axisC && (latitudeKind === 'planetocentric' || latitudeKind === 'planetographic')
    ? { a: axisA.value, b: axisB.value, c: axisC.value, latitude: latitudeKind, source: axisA.source } as const : null
  // A cloud map may have no IAU landmarks. The manifest, not the gazetteer, determines coverage.
  const available = typeof __SOLAR_SURFACE_IDS__ === 'undefined' ? [] as readonly (number | string)[] : __SOLAR_SURFACE_IDS__
  const hasMap = features.length > 0 || available.includes(bodyId) || available.includes(naifFromBodyId(bodyId) ?? bodyId)
  if (!facts.length && !hasMap) return null
  return <section className="reference-facts" aria-label={zh ? '带出处的参考数据' : 'Cited reference data'}>
    {facts.length > 0 && <>
      <h4>{zh ? '参考参数（带出处）' : 'Reference parameters (cited)'}</h4>
      <table className="reference-table">
        <thead><tr><th scope="col">{zh ? '参数' : 'Parameter'}</th><th scope="col">{zh ? '数值' : 'Value'}</th><th scope="col">{zh ? '出处' : 'Source'}</th></tr></thead>
        <tbody>{facts.map(fact => <tr key={fact.name}>
          <th scope="row">{parameterLabel(fact.name, language)}</th>
          <td><data value={fact.value}>{formatFactValue(fact.value)}</data>{fact.sigma !== undefined && <> ± {formatFactValue(fact.sigma)}</>} {factUnitLabel(fact.name, attributes, language)}</td>
          <td>{fact.source?.url ? <a href={fact.source.url} target="_blank" rel="noreferrer" title={fact.claim?.links[0]?.quote}>{fact.source.title} ↗</a> : '—'}</td>
        </tr>)}</tbody>
      </table>
      <p className="fine-print">{zh ? '数值按出处原样记录；“±”为出处给出的不确定度，未给出时省略。不同出处的历元与参考面可能不同。' : 'Values are recorded as printed by the source; “±” is the source’s stated uncertainty and is omitted when none is printed. Epochs and reference planes differ between sources.'}</p>
      <button className="quiet-button" onClick={() => { uiActions.setCompareBodies([bodyId, ...(bodyId === 'earth' ? [] : ['earth'])]); uiActions.navigate('compare') }}>{zh ? '与其他天体对比' : 'Compare with other bodies'}</button>
    </>}
    {hasMap && <>
      <h4>{features.length ? (zh ? 'IAU 地表地名' : 'IAU surface features') : (zh ? '全球观测图' : 'Global observations')}</h4>
      <button className="quiet-button surface-map-toggle" aria-expanded={surfaceMap !== null} onClick={() => uiActions.setSurfaceMap(surfaceMap ? null : 'equirectangular')}>
        {surfaceMap ? (zh ? '收起地图' : 'Hide the map') : features.length > 1 ? (zh ? '在地图上查看与测距' : 'Show on a map and measure') : (zh ? '查看地图' : 'Show map')}
      </button>
      {surfaceMap && <Suspense fallback={<p className="muted-copy" role="status">{zh ? '正在读取地图…' : 'Loading the map…'}</p>}>
        <SurfaceMap bodyId={bodyId} bodyName={bodyName ?? index.entities.get(bodyId)?.name[language] ?? bodyId} features={features} view={surfaceMap} onView={uiActions.setSurfaceMap} camera={surfaceCamera} onCamera={uiActions.setSurfaceCamera} sunFromBody={sunFromBody} zh={zh}
          radius={meanRadius ? { km: meanRadius.value, source: meanRadius.source } : null} ellipsoid={ellipsoid} />
      </Suspense>}
      {features.length > 0 && <ul className="reference-features">{features.map(feature => <li key={feature.entity.id}>
        {/* The IAU name is authoritative; Chinese names are editorial translations. */}
        <strong lang="en">{feature.entity.name.en}</strong>{zh && feature.entity.name.zh && <span>{feature.entity.name.zh}（译名）</span>}
        <span>{feature.lat.toFixed(2)}°, {feature.lon.toFixed(2)}°E{feature.diameterKm ? ` · Ø ${feature.diameterKm} ${zh ? '千米' : 'km'}` : ''}{feature.approvalYear ? ` · IAU ${feature.approvalYear}` : ''}</span>
        {feature.source?.url && <a href={feature.source.url} target="_blank" rel="noreferrer">{zh ? '地名辞典' : 'Gazetteer'} ↗</a>}
      </li>)}</ul>}
    </>}
  </section>
}
