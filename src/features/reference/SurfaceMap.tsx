// The IAU surface features of one body on a map of that body: a choice of projections,
// a graticule, a scale bar and circles of the gazetteer's diameters from the body's cited
// mean radius, great-circle distances between features, and the day side at the
// simulation time from the site's ephemerides and the pinned PCK rotation model. Under it, when the shared Orbcraft
// surface pack has the body, its measured global image (drawn by this map's own projection) and a probe of the source
// pixel and elevation cell (ObservedMapLayer.tsx, src/lib/observedMap.ts); the same reader serves the 3D globes.
// With day and night shown, the eclipse shadows other bodies cast at that instant, from the same states, attitude and
// eclipse model as the 3D globes, and a probe of the solar disc's uncovered fraction (SurfaceShadow.tsx).
// The base can instead be a shaded relief of the pack's measured elevation layer (src/lib/reliefLayer.ts), and two
// chosen features get an elevation profile along the route between them (ElevationProfile.tsx).
// Loaded only when a reader opens the map.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { geoPath, type GeoPermissibleObjects, type GeoProjection } from 'd3-geo'
import { polarCameras, projectionCameras } from '@dajiaohuang/orbcraft/view/interact'
import { CameraView, type CameraView as MountedView } from '@dajiaohuang/orbcraft/react/camera'
import { ZoomControls } from '@dajiaohuang/orbcraft/react/map-ui'
import { azimuthalEquidistantChoice, loadProjectionChoice, mollweideChoice, projectionReady, stereographicChoice } from '@dajiaohuang/orbcraft/projections/catalog'
import { azimuthalEquidistantLabel, equirectangularLabel, mollweideLabel, orthographicLabel, projectionDefinition, stereographicLabel, visiblePointProjector, type ProjectionId, type ProjectionLabel } from '@dajiaohuang/orbcraft'
import { geodesicCircle, initialBearing, sphereDistance } from '@dajiaohuang/orbcraft/geodesy'
import { graticule, nightHemisphere, scaleBar } from '@dajiaohuang/orbcraft/guides'
import { graticuleLabelRequests, layoutLabels, pointLabelCandidates, POINTS_FIRST, type LabelBox, type LabelRequest } from '@dajiaohuang/orbcraft/labels'
import type { SourceRecord } from '@dajiaohuang/orbcraft/content'
import { SURFACE_MAP_VIEWS, SURFACE_ZOOM_LIMITS, type SurfaceCamera, type SurfaceMapView } from './surfaceMapViews'
import type { SurfaceFeature } from './referenceData'
import type { Vec3 } from './subsolar'
import type { Daylight } from './daylight'
import type { TriaxialBody } from './triaxialBody'
import { ElevationProfile } from './ElevationProfile'
import { RELIEF_EXAGGERATIONS, reliefLayer, type ReliefExaggeration } from '../../lib/reliefLayer'
import type { ObservedMap } from '../../lib/observedMap'
import { ObservedMapCanvas, ObservedProbeLine, type ObservedProbeHandle } from './ObservedMapLayer'
import { useObservedMap } from '../../lib/observedMap'
import { ObservedSurfaceNotice } from '../../components/ObservedSurfaceNotice'
import { SurfaceShadowCanvas, SurfaceShadowNotice, SurfaceShadowProbe, type SurfaceShadowProbeHandle } from './SurfaceShadow'
import { useSurfaceShadow } from '../../lib/surfaceShadowState'
import './surface-map.css'

const ZOOM_LABELS_EN = { group: 'Zoom', in: 'Zoom in', out: 'Zoom out' }
const ZOOM_LABELS_ZH = { group: '缩放', in: '放大', out: '缩小' }

export type SunFromBody = () => { sunFromBodyEcliptic: Vec3; etSeconds: number } | null
export type CitedRadius = { km: number; source?: SourceRecord }
/** Cited semi-axes in km along the body-fixed x (0° E), y (90° E) and z axes, and the kind of the gazetteer's latitudes. */
export type CitedEllipsoid = { a: number; b: number; c: number; latitude: 'planetocentric' | 'planetographic'; source?: SourceRecord }

type Props = {
  bodyId: string
  bodyName: string
  features: SurfaceFeature[]
  radius: CitedRadius | null
  /** Present for a body whose night and scale bar are drawn on its triaxial ellipsoid. */
  ellipsoid: CitedEllipsoid | null
  view: SurfaceMapView
  onView: (view: SurfaceMapView) => void
  /** Where the map opens (a shared link's camera), read once; null for the fitted view. Later values are not followed. */
  camera: SurfaceCamera | null
  /** Called with the camera each time the map comes to rest away from its fitted view, and with null at the fitted view. */
  onCamera: (camera: SurfaceCamera | null) => void
  /** Present when the body's position at the simulation time comes from the site's ephemerides. */
  sunFromBody: SunFromBody | null
  zh: boolean
}

const BASE: Record<SurfaceMapView, ProjectionId> = {
  equirectangular: 'equirectangular', mollweide: 'mollweide', orthographic: 'orthographic',
  'north-polar': 'stereographic', 'south-polar': 'stereographic', 'azimuthal-equidistant': 'azimuthal-equidistant',
}
const SQUARE = new Set<SurfaceMapView>(['orthographic', 'north-polar', 'south-polar', 'azimuthal-equidistant'])
const SPHERE = { type: 'Sphere' } as const
const COARSE_LINES = graticule({ step: [30, 30], precision: 2 })
const FINE_LINES = graticule({ step: [10, 10], precision: 1 })

// Names from the library's constants, which need neither d3 nor the projection to be registered,
// so that the choices read the same before an extended projection has loaded.
const NAME: Record<SurfaceMapView, ProjectionLabel> = {
  equirectangular: equirectangularLabel, mollweide: mollweideLabel, orthographic: orthographicLabel,
  'north-polar': stereographicLabel, 'south-polar': stereographicLabel, 'azimuthal-equidistant': azimuthalEquidistantLabel,
}

function viewLabel(view: SurfaceMapView, zh: boolean) {
  const name = NAME[view][zh ? 'zh' : 'en']
  if (view === 'north-polar') return zh ? '北极立体（半球）' : 'North polar stereographic (hemisphere)'
  if (view === 'south-polar') return zh ? '南极立体（半球）' : 'South polar stereographic (hemisphere)'
  if (view === 'azimuthal-equidistant') return zh ? `${name}（以起点为中心）` : `${name} (centred on the start)`
  if (view === 'orthographic') return zh ? `${name}（以起点为中心）` : `${name} (centred on the start)`
  if (view === 'equirectangular') return zh ? `${name}（简单圆柱）` : `${name} (simple cylindrical)`
  return zh ? `${name}（等积）` : `${name} (equal-area)`
}

// Extended projections are registered on first use, each from its own entry and chunk (the catalogue's choices load them).
const EXTENDED = [mollweideChoice, stereographicChoice, azimuthalEquidistantChoice]
const ensureProjection = (id: ProjectionId) => loadProjectionChoice(EXTENDED, id)

// The projection of a view as the page frames it: the views centred on the start feature turn the sphere to it.
function baseProjection(view: SurfaceMapView, center: [number, number]): GeoProjection | null {
  const definition = projectionDefinition(BASE[view])
  if (!definition) return null
  const projection = definition.create()
  if (view === 'orthographic' || view === 'azimuthal-equidistant') projection.rotate([-center[0], -center[1], 0])
  return projection
}

// Pan and zoom over the page's own framing (orbcraft 0.35 `projectionCameras` with `fitMargin`, and `polarCameras` for
// the hemispheres): zoom 0 fits the whole sphere 6 px clear of the viewport (measured once per viewport size), zoom scales
// it about the pointer. The views centred on the start feature turn the sphere when dragged; the others (the cylindrical
// maps and the polar hemispheres) slide, so a polar view stays centred on its pole's hemisphere.
const ZOOM_LIMITS = SURFACE_ZOOM_LIMITS
const MARGIN = 6
const PRECISION = 0.3
function surfaceCameras(view: SurfaceMapView, center: [number, number]) {
  if (view === 'north-polar' || view === 'south-polar') return polarCameras(view === 'north-polar' ? 'north' : 'south', { projection: 'stereographic', margin: MARGIN, precision: PRECISION })
  return projectionCameras(() => baseProjection(view, center)!, { fitMargin: MARGIN, precision: PRECISION, pan: view === 'orthographic' || view === 'azimuthal-equidistant' ? 'rotate' : 'translate' })
}

// Label widths at 11 px: CJK and full-width characters are about a full em, Latin about 0.56 em.
const wide = (char: string) => { const code = char.codePointAt(0) ?? 0; return (code >= 0x3000 && code <= 0x9fff) || (code >= 0xff00 && code <= 0xffef) }
const labelWidth = (text: string) => Math.ceil([...text].reduce((sum, char) => sum + (wide(char) ? 11 : 6.2), 0))

const formatKm = (km: number, zh: boolean) => `${km.toLocaleString(zh ? 'zh-CN' : 'en-US', { maximumFractionDigits: km < 100 ? 1 : 0 })} ${zh ? '千米' : 'km'}`
const formatScale = (metres: number, zh: boolean) => metres >= 1000 ? formatKm(metres / 1000, zh) : `${metres} ${zh ? '米' : 'm'}`

export function SurfaceMap({ bodyId, bodyName, features, radius, ellipsoid, view, onView, camera: linkedCamera, onCamera, sunFromBody, zh }: Props) {
  const id = useId()
  const host = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(240)
  // Bumped when an extended projection has been registered, so that the map draws it.
  const [, setRegistrations] = useState(0)
  const ready = projectionReady(BASE[view]) ? BASE[view] : null
  const [from, setFrom] = useState(features[0]?.entity.id ?? '')
  const [to, setTo] = useState(features[1]?.entity.id ?? '')
  const [showNight, setShowNight] = useState(false)
  // The measured global image under the map (and its elevation for the probe), from the shared surface pack.
  const [showObserved, setShowObserved] = useState(true)
  const observed = useObservedMap(bodyId, showObserved)
  // The base under the map: the measured image, or a shaded relief of the measured elevation (display light and colours).
  const [base, setBase] = useState<'image' | 'relief'>('image')
  const [exaggeration, setExaggeration] = useState<ReliefExaggeration>(1)
  const relief = useMemo(() => base === 'relief' && showObserved && observed.elevation && radius
    ? reliefLayer(observed.elevation, radius.km * 1000, exaggeration) : null, [base, showObserved, observed.elevation, radius, exaggeration])
  const reliefMap = useMemo((): ObservedMap | null => {
    if (!relief) return null
    const canvas = document.createElement('canvas')
    canvas.width = relief.width
    canvas.height = relief.height
    canvas.getContext('2d')?.putImageData(new ImageData(relief.data as Uint8ClampedArray<ArrayBuffer>, relief.width, relief.height), 0, 0)
    return { ...observed, image: canvas, pixels: { width: relief.width, height: relief.height, data: relief.data } }
  }, [relief, observed])
  const baseMap = base === 'relief' ? reliefMap : observed
  const observedShown = showObserved && !!baseMap?.image
  const probe = useRef<ObservedProbeHandle>(null)
  const shadowProbe = useRef<SurfaceShadowProbeHandle>(null)
  const projectionRef = useRef<GeoProjection | null>(null)
  const probeAt = useCallback((pixel: readonly [number, number] | null) => {
    const projection = projectionRef.current
    const point = pixel && projection ? projection.invert?.([pixel[0], pixel[1]]) : null
    // Only a pixel the map shows a point at (it projects back within half a pixel): not outside the outline or a clip.
    const back = point && Number.isFinite(point[0]) && Number.isFinite(point[1]) ? visiblePointProjector(projection!)(point) : null
    if (point && back && pixel && Math.hypot(back[0] - pixel[0], back[1] - pixel[1]) <= 0.5) { probe.current?.point(point[0], point[1]); shadowProbe.current?.point(point[0], point[1]) }
    else if (!pixel) { probe.current?.clear(); shadowProbe.current?.clear() }
  }, [])
  const [computed, setComputed] = useState<{ key: string; value: Daylight | 'unavailable' } | null>(null)

  useEffect(() => {
    const element = host.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(200, Math.floor(entry.contentRect.width))))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (ready) return
    let cancelled = false
    void ensureProjection(BASE[view]).then(() => { if (!cancelled) setRegistrations(count => count + 1) })
    return () => { cancelled = true }
  }, [ready, view])

  // Day and night follow the simulation clock while shown.
  const sun = showNight && sunFromBody ? sunFromBody() : null
  const sunKey = sun ? `${bodyId}/${sun.etSeconds}/${sun.sunFromBodyEcliptic.join(',')}` : ''
  useEffect(() => {
    if (!sun) return
    let cancelled = false
    void import('./daylight').then(module => module.daylightAt(bodyId, sun.sunFromBodyEcliptic, sun.etSeconds))
      .then(result => { if (!cancelled) setComputed({ key: sunKey, value: result ?? 'unavailable' }) }, () => { if (!cancelled) setComputed({ key: sunKey, value: 'unavailable' }) })
    return () => { cancelled = true }
    // sunKey stands for the vector and epoch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sunKey])
  const daylight: Daylight | 'unavailable' | null = !showNight ? null : !sun ? 'unavailable' : computed?.value ?? null
  // Eclipse shadows with day and night, only where the ephemerides give the body's position (as for the night side).
  const shadow = useSurfaceShadow({ bodyId, enabled: showNight && !!sunFromBody, ellipsoid, sphereKm: radius?.km ?? null, zh })
  const shadowPrepared = shadow.status === 'ready' && shadow.prepared?.field ? shadow.prepared : null
  // The SVG's background and sphere fill go transparent over a layer drawn under it (the image, the shadow).
  const underlay = observedShown || !!shadowPrepared

  const start = features.find(feature => feature.entity.id === from)
  const end = features.find(feature => feature.entity.id === to)
  const center: [number, number] = start ? [start.lon, start.lat] : [0, 0]
  const height = SQUARE.has(view) ? Math.min(width, 420) : Math.round(width / 2)
  const radiusM = radius ? radius.km * 1000 : null
  // The triaxial body and the geodesic circles of the ellipsoid load in one chunk, only for a body whose pack cites a, b
  // and c (Mimas, Miranda): a map of a sphere carries neither. The map draws nothing of such a body until both are
  // ready, rather than the sphere's night, scale bar and circles in between. (copySharedChunks() copies the part of
  // d3-geo that the chunk shares with the map, so loading it apart costs no request for that part.)
  const shape = ellipsoid ? `${ellipsoid.a}/${ellipsoid.b}/${ellipsoid.c}/${ellipsoid.latitude}` : ''
  const [triaxial, setTriaxial] = useState<{ shape: string; features: SurfaceFeature[]; shaped: TriaxialBody; circles: Map<string, GeoJSON.Polygon> } | null>(null)
  useEffect(() => {
    if (!ellipsoid) return
    let cancelled = false
    void import('./triaxialCircles').then(module => {
      if (cancelled) return
      const shaped = module.triaxialBody(ellipsoid)
      const circles = new Map(features.filter(feature => feature.diameterKm).map(feature => [feature.entity.id, module.triaxialCircle(shaped.body, [feature.lon, feature.lat], feature.diameterKm! * 500)]))
      setTriaxial({ shape, features, shaped, circles })
    })
    return () => { cancelled = true }
    // shape stands for the radii and the latitude kind.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, features])
  const current = ellipsoid && triaxial?.shape === shape && triaxial.features === features ? triaxial : null
  const shaped = current?.shaped ?? null
  const body = shaped?.body ?? null
  const triaxialCircles = current?.circles ?? null
  const shapePending = !!ellipsoid && !current
  const sunOverhead = useMemo(() => typeof daylight === 'object' && daylight ? shaped ? shaped.overhead(daylight.subsolar) : daylight.subsolar : null, [daylight, shaped])

  const drawable = ready === BASE[view] && !shapePending
  // A new camera model (and so the fitted view) for another projection or another start of the centred views.
  const centred = view === 'orthographic' || view === 'azimuthal-equidistant'
  const modelKey = `${bodyId}/${view}${centred ? `/${center[0]},${center[1]}` : ''}`
  const model = useMemo(() => drawable ? surfaceCameras(view, center) : null,
    // modelKey stands for the view and the centre of the centred views.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drawable, modelKey])
  // A link's camera belongs to the first model only (its body and view); another body or view opens fitted.
  const [linked] = useState(linkedCamera)
  const [seenKey, setSeenKey] = useState(modelKey)
  const [leftLinked, setLeftLinked] = useState(false)
  if (seenKey !== modelKey) { setSeenKey(modelKey); setLeftLinked(true) }
  const opensOn = linked && !leftLinked ? linked : null
  useEffect(() => { if (leftLinked) onCamera(null) }, [leftLinked, modelKey, onCamera])
  const [mounted, setMounted] = useState<MountedView | null>(null)
  // Whether the camera has left the fitted view (zoomed, or moved at all), for the reset button and data-zoomed.
  const [cameraState, setCameraState] = useState(() => ({ key: modelKey, zoomed: !!opensOn && opensOn.zoom > 0.01, moved: !!opensOn }))
  const zoomed = cameraState.key === modelKey && cameraState.zoomed
  const moved = cameraState.key === modelKey && cameraState.moved

  const draw = useCallback((projection: GeoProjection, zoom: number) => {
    const path = geoPath(projection)
    const visible = visiblePointProjector(projection)
    const d = (object: GeoPermissibleObjects) => path(object) ?? ''
    // Zoomed in, the graticule is drawn every 10° and the labels, the scale bar's point and the parallels' meridian
    // follow the middle of the view; at zoom 0 the map is drawn as before the camera (the start feature's values).
    const close = zoom >= 1.5
    const lines = close ? FINE_LINES : COARSE_LINES
    const cylindrical = view === 'equirectangular' || view === 'mollweide'
    const middle = zoom > 0.01 ? projection.invert?.([width / 2, height / 2]) ?? null : null
    const anchor: [number, number] = middle && Number.isFinite(middle[0]) && Number.isFinite(middle[1]) ? [middle[0], middle[1]] : center
    const mapFeatures = features.filter(feature => {
      const minimumZoom = feature.entity.attributes?.minimumMapZoom
      return typeof minimumZoom !== 'number' || zoom >= minimumZoom || feature === start || feature === end
    })
    const points = mapFeatures.map(feature => ({ feature, xy: visible([feature.lon, feature.lat]) }))
    // The scale bar sits bottom right; labels keep out of it.
    const bar = body ?? radiusM ? scaleBar(projection, anchor, body ?? radiusM!, { maxPixels: Math.min(110, width / 3) }) : null
    const barText = bar ? `${formatScale(bar.metres, zh)}${bar.isotropic ? '' : zh ? '（东西向）' : ' (east–west)'}` : ''
    const barBox: LabelBox | null = bar ? [width - Math.max(bar.pixels, labelWidth(barText) * 10 / 11) - 18, height - 30, width - 4, height - 4] : null
    // One layout for the feature names (11 px, 14 px boxes, in the gazetteer's order) and then the graticule's values
    // (9 px), so that neither prints over the other or the scale bar. Meridians are labelled every 60° (`step`); the
    // azimuthal views leave the equator unlabelled. On the polar and globe views the library refuses meridian labels where
    // the meridians converge and near the limb.
    const labelled = cylindrical ? lines : lines.filter(({ properties: { kind, value } }) => kind !== 'parallel' || value !== 0)
    type Label = { id: string; text: string; grid: boolean }
    const requests: LabelRequest<Label>[] = points.flatMap(({ feature, xy }) => {
      if (!xy) return []
      const text = zh && feature.entity.name.zh ? feature.entity.name.zh : feature.entity.name.en
      const w = labelWidth(text)
      return [{ kind: 'point', width: w, height: 14, candidates: pointLabelCandidates(xy[0], xy[1], w, 14), data: { id: feature.entity.id, text, grid: false } }]
    })
    for (const request of graticuleLabelRequests(labelled, projection, {
      step: close ? [30, 10] : [60, 30], extent: [[0, 0], [width, height]],
      meridianLatitude: middle ? anchor[1] : cylindrical ? 0 : view === 'south-polar' ? -0.5 : 0.5,
      parallelLongitude: middle ? cylindrical ? projection.invert?.([8, height / 2])?.[0] ?? anchor[0] : anchor[0] : cylindrical ? -179.9 : center[0],
      measure: text => [labelWidth(text) * 9 / 11, 9],
    })) requests.push({ ...request, data: { id: `${request.data!.kind}${request.data!.value}`, text: request.data!.text, grid: true } })
    const laidOut = layoutLabels(requests, { width, height, gap: 4, order: POINTS_FIRST, keepOut: barBox ? [barBox] : [] })
    // Text starts at the box's left; the baseline is 3 px (names) or 2 px (graticule) above its bottom.
    const placed = laidOut.filter(label => !label.request.data!.grid).map(label => ({ ...label.request.data!, x: label.box[0], y: label.box[3] - 3 }))
    const grid = laidOut.filter(label => label.request.data!.grid).map(label => ({ ...label.request.data!, x: label.box[0], y: label.box[3] - 2 }))
    const circles = body ? [...triaxialCircles ?? []].map(([id, circle]) => ({ id, d: d(circle) }))
      : radiusM ? mapFeatures.filter(feature => feature.diameterKm).map(feature => ({
        id: feature.entity.id, d: d(geodesicCircle([feature.lon, feature.lat], feature.diameterKm! * 500, radiusM, { steps: 72 })),
      })) : []
    const night = typeof daylight === 'object' && daylight ? d(nightHemisphere(daylight.subsolar, body ? { body } : {})) : ''
    const subsolar = sunOverhead ? visible(sunOverhead) : null
    const route = start && end && start !== end ? d({ type: 'LineString', coordinates: [[start.lon, start.lat], [end.lon, end.lat]] }) : ''
    return { sphere: d(SPHERE), lines: lines.map(line => d(line)).join(''), grid, points, placed, circles, bar, barText, barBox, night, subsolar, route }
    // center derives from start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, width, height, features, radiusM, body, triaxialCircles, daylight, sunOverhead, start, end, zh])
  type Drawing = ReturnType<typeof draw>

  const distance = start && end && start !== end && radiusM ? {
    km: sphereDistance([start.lon, start.lat], [end.lon, end.lat], radiusM) / 1000,
    bearing: initialBearing([start.lon, start.lat], [end.lon, end.lat]),
  } : null
  const name = (feature: SurfaceFeature) => zh && feature.entity.name.zh ? `${feature.entity.name.zh} · ${feature.entity.name.en}` : feature.entity.name.en

  const surface = (drawing: Drawing | null) =>
    <svg className="surface-map-svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
      style={underlay ? { position: 'relative', background: 'transparent' } : undefined} data-observed={observedShown ? 'true' : undefined} data-shadow={shadowPrepared ? 'true' : undefined}
      aria-label={!features.length ? (zh ? `${bodyName} 的观测图，${viewLabel(view, zh)}` : `Observations of ${bodyName}, ${viewLabel(view, zh)}`) : zh ? `${bodyName} 的 IAU 地名分布图，${viewLabel(view, zh)}` : `IAU surface features of ${bodyName}, ${viewLabel(view, zh)}`}
      data-view={view} data-ready={drawing ? 'true' : 'false'} data-zoomed={zoomed ? 'true' : undefined} data-shape={body ? 'triaxial' : undefined}>
      {drawing && <>
        <path className="surface-map-sphere" d={drawing.sphere} style={underlay ? { fill: 'transparent' } : undefined} />
        {drawing.night && <path className="surface-map-night" d={drawing.night} data-testid="surface-map-night" />}
        <path className="surface-map-graticule" d={drawing.lines} />
        {drawing.circles.map(circle => <path key={circle.id} className="surface-map-extent" d={circle.d} />)}
        {drawing.route && <path className="surface-map-route" d={drawing.route} />}
        <path className="surface-map-outline" d={drawing.sphere} />
        {drawing.grid.map(label => <text key={label.id} className="surface-map-grid-label" x={label.x} y={label.y}>{label.text}</text>)}
        {drawing.points.map(({ feature, xy }) => xy && <circle key={feature.entity.id} className={`surface-map-point${feature === start || feature === end ? ' selected' : ''}`} cx={xy[0]} cy={xy[1]} r={feature === start || feature === end ? 4 : 3}
          onClick={() => setFrom(feature.entity.id)}><title>{name(feature)}</title></circle>)}
        {drawing.placed.map(label => <text key={label.id} className="surface-map-label" x={label.x} y={label.y}>{label.text}</text>)}
        {drawing.subsolar && <g className="surface-map-subsolar" transform={`translate(${drawing.subsolar[0]},${drawing.subsolar[1]})`}><circle r={5} /><circle r={1.5} /></g>}
        {drawing.bar && drawing.barBox && <g className="surface-map-scale" data-testid="surface-map-scale">
          <rect x={drawing.barBox[0]} y={drawing.barBox[1]} width={drawing.barBox[2] - drawing.barBox[0]} height={drawing.barBox[3] - drawing.barBox[1]} rx={3} />
          <path d={`M${width - drawing.bar.pixels - 10},${height - 10}h${drawing.bar.pixels}`} />
          <text x={width - 10} y={height - 15} textAnchor="end">{drawing.barText}</text>
        </g>}
      </>}
    </svg>

  return <div className="surface-map" ref={host}>
    <div className="surface-map-controls">
      <label htmlFor={`${id}-view`}>{zh ? '投影' : 'Projection'}</label>
      <select id={`${id}-view`} value={view} onChange={event => onView(event.target.value as SurfaceMapView)}>
        {SURFACE_MAP_VIEWS.map(option => <option key={option} value={option}>{viewLabel(option, zh)}</option>)}
      </select>
    </div>
    {model ? <CameraView key={modelKey} className="surface-map-view" style={{ width, height }} model={model} camera={opensOn ?? model.fitted({ width, height })}
      limits={ZOOM_LIMITS} onView={setMounted}
      render={frame => { projectionRef.current = frame.projection }}
      onHover={pixel => probeAt(pixel)} onPick={pixel => probeAt(pixel)}
      onCameraCommit={camera => {
        const fitted = model.fitted({ width, height })
        const away = camera.zoom > 0.01 || Math.abs(camera.longitude - fitted.longitude) > 1e-6 || Math.abs(camera.latitude - fitted.latitude) > 1e-6
        onCamera(away ? { longitude: camera.longitude, latitude: camera.latitude, zoom: camera.zoom } : null)
      }} onCameraChange={camera => {
        const fitted = model.fitted({ width, height })
        const next = { key: modelKey, zoomed: camera.zoom > 0.01, moved: camera.zoom > 0.01 || Math.abs(camera.longitude - fitted.longitude) > 1e-6 || Math.abs(camera.latitude - fitted.latitude) > 1e-6 }
        if (next.zoomed !== zoomed || next.moved !== moved) setCameraState(next)
      }}
      aria-label={zh ? '拖动平移，滚轮或双指缩放' : 'Drag to pan, scroll or pinch to zoom'}>
      {frame => {
        const drawing = draw(frame.projection, frame.camera.zoom)
        return <>
          {showObserved && baseMap && <ObservedMapCanvas map={baseMap} projection={frame.projection} view={BASE[view]} outline={drawing.sphere} width={width} height={height} moving={frame.interacting} />}
          {shadowPrepared && <SurfaceShadowCanvas prepared={shadowPrepared} projection={frame.projection} outline={drawing.sphere} width={width} height={height} moving={frame.interacting} base={!observedShown} />}
          {surface(drawing)}
        </>
      }}
    </CameraView> : surface(null)}
    {model && <div className="surface-map-zoom">
      <ZoomControls controller={mounted?.controller} step={1} labels={zh ? ZOOM_LABELS_ZH : ZOOM_LABELS_EN} />
      <button type="button" disabled={!moved} onClick={() => mounted?.controller.animateTo(model.fitted({ width, height }))}>{zh ? '复位' : 'Reset view'}</button>
    </div>}
    {!model && <p className="muted-copy" role="status">{zh ? '正在准备投影…' : 'Preparing the projection…'}</p>}

    <label className="surface-map-night-toggle">
      <input type="checkbox" checked={showObserved} onChange={event => setShowObserved(event.target.checked)} data-testid="surface-map-observed-toggle" />
      {zh ? '显示实测全球影像（来自 Orbcraft 表面图包，关闭即释放）' : 'Show the measured global image (Orbcraft surface pack; turning it off releases it)'}
    </label>
    {showObserved && <>
      <fieldset className="surface-map-base" data-testid="surface-map-base">
        <legend>{zh ? '底图' : 'Base layer'}</legend>
        <label><input type="radio" name={`${bodyId}-surface-base`} checked={base === 'image'} onChange={() => setBase('image')} />{zh ? '实测影像' : 'Measured image'}</label>
        <label><input type="radio" name={`${bodyId}-surface-base`} checked={base === 'relief'} onChange={() => setBase('relief')} data-testid="surface-map-relief-toggle" />{zh ? '实测高程晕渲' : 'Relief from measured elevation'}</label>
        {base === 'relief' && <label>{zh ? '垂直夸大' : 'Vertical exaggeration'}<select value={exaggeration} onChange={event => setExaggeration(Number(event.target.value) as ReliefExaggeration)}>
          {RELIEF_EXAGGERATIONS.map(value => <option key={value} value={value}>×{value}</option>)}</select></label>}
      </fieldset>
      {base === 'relief' && (relief
        ? <p className="fine-print" data-testid="surface-map-relief-note" data-low={relief.lowM} data-high={relief.highM}>{zh
          ? `高程是图包实测值，未改动（基准：${observed.elevation?.datum}）；颜色从 ${relief.lowM.toLocaleString('zh-CN')} 米到 ${relief.highM.toLocaleString('zh-CN')} 米（该层第 2 至第 98 百分位），光从西北 45° 照来，垂直夸大 ×${relief.exaggeration}。颜色和光照只是显示设定，不是这个天体在任何时刻的真实光照；空缺透明。`
          : `Heights are the pack's measured values, unchanged (datum: ${observed.elevation?.datum}). Colours span ${relief.lowM.toLocaleString('en-US')} m to ${relief.highM.toLocaleString('en-US')} m (the layer's 2nd to 98th percentile), lit from the north-west at 45°, vertical exaggeration ×${relief.exaggeration}. Colours and light are display settings, not the body's real illumination at any time; gaps are transparent.`}</p>
        : <p className="fine-print" role="status" data-testid="surface-map-relief-missing">{observed.state?.status === 'error'
          ? (zh ? '高程层读取失败，无法画晕渲。' : 'The elevation layer could not be read, so there is no relief to draw.')
          : observed.state?.status === 'unavailable' || observed.state?.status === 'ready' && !observed.elevation && !observed.state.elevation?.loadingWidth
          ? (zh ? '图包里没有这个天体的高程层，无法画晕渲。' : 'The surface pack has no elevation layer for this body, so there is no relief to draw.')
          : (zh ? '正在读取高程层……' : 'Reading the elevation layer…')}</p>)}
      <ObservedProbeLine map={observed} zh={zh} handle={probe} />
      {observed.state?.status === 'unavailable' && <p className="fine-print" role="status" data-testid="surface-map-observed-missing">{zh ? '图包里没有这个天体的全球影像，地图只画地名与经纬网。' : 'The surface pack has no global image of this body; the map shows the features and graticule only.'}</p>}
      <ObservedSurfaceNotice state={observed.state} bodyName={bodyName} placement="inline" />
    </>}

    {features.length > 1 && <fieldset className="surface-map-distance">
      <legend>{zh ? '两地之间的大圆距离' : 'Great-circle distance between two features'}</legend>
      <label>{zh ? '起点' : 'Start'}<select value={from} onChange={event => setFrom(event.target.value)}>{features.map(feature => <option key={feature.entity.id} value={feature.entity.id}>{name(feature)}</option>)}</select></label>
      <label>{zh ? '终点' : 'End'}<select value={to} onChange={event => setTo(event.target.value)}>{features.map(feature => <option key={feature.entity.id} value={feature.entity.id}>{name(feature)}</option>)}</select></label>
      {!radius ? <p className="fine-print">{zh ? '本站没有这个天体带出处的平均半径，不给出距离和比例尺。' : 'Solar has no cited mean radius for this body, so no distance or scale is given.'}</p>
        : distance ? <p className="surface-map-result" role="status" data-testid="surface-map-distance" data-km={distance.km.toFixed(3)}>
          <strong>{formatKm(distance.km, zh)}</strong> · {zh ? '起始方位' : 'initial bearing'} {distance.bearing.toFixed(1)}°
        </p> : <p className="fine-print">{zh ? '请选择两个不同的地名。' : 'Choose two different features.'}</p>}
      {distance && start && end && radiusM && showObserved && observed.state?.status !== 'unavailable' && <ElevationProfile start={start} end={end} radiusM={radiusM}
        elevation={observed.elevation} loading={observed.state?.status === 'pending' || observed.state?.status === 'loading' || !observed.state} zh={zh} />}
    </fieldset>}

    <label className="surface-map-night-toggle">
      <input type="checkbox" checked={showNight} disabled={!sunFromBody} onChange={event => setShowNight(event.target.checked)} data-testid="surface-map-night-toggle" />
      {zh ? '显示模拟时刻的昼夜与食影' : 'Show day, night and eclipse shadows at the simulation time'}
    </label>
    {showNight && daylight === 'unavailable' && <p className="fine-print" role="status">{zh ? '此时刻没有这个天体的星历位置或自转模型，不显示昼夜。' : 'No ephemeris position or rotation model for this body at this time, so day and night are not shown.'}</p>}
    {showNight && typeof daylight === 'object' && daylight && sunOverhead && <p className="fine-print" data-testid="surface-map-subsolar" data-lon={sunOverhead[0].toFixed(3)} data-lat={sunOverhead[1].toFixed(3)}>
      {zh ? '日下点' : 'Subsolar point'} {Math.abs(sunOverhead[1]).toFixed(2)}°{sunOverhead[1] >= 0 ? 'N' : 'S'}, {((sunOverhead[0] + 360) % 360).toFixed(2)}°E.{' '}
      {body && ellipsoid ? (zh ? `太阳方向取自站点星历，天体朝向取自 pck00011 的 IAU 自转模型（NAIF ${daylight.pckId}）；阴影为三轴椭球 ${ellipsoid.a} × ${ellipsoid.b} × ${ellipsoid.c} 千米上太阳低于地平的部分（日下点是太阳位于天顶处，坐标为辞典的${ellipsoid.latitude === 'planetographic' ? '行星面' : '行星中心'}坐标；太阳视为无穷远的点），不计地形和光行时。`
        : `The Sun's direction comes from the site's ephemerides and the body's orientation from the IAU rotation model of pck00011 (NAIF ${daylight.pckId}); the shade is where the Sun is below the horizon of the triaxial ellipsoid ${ellipsoid.a} × ${ellipsoid.b} × ${ellipsoid.c} km (the subsolar point is where the Sun stands at the zenith, in the gazetteer's ${ellipsoid.latitude} coordinates; the Sun a point at infinity), without terrain or light time.`)
        : zh ? `太阳方向取自站点星历，天体朝向取自 pck00011 的 IAU 自转模型（NAIF ${daylight.pckId}）；阴影为几何半球（天体视为球体，太阳视为无穷远的点），不计大气折射、地形和光行时。`
        : `The Sun's direction comes from the site's ephemerides and the body's orientation from the IAU rotation model of pck00011 (NAIF ${daylight.pckId}); the shade is the geometric hemisphere (the body a sphere, the Sun a point at infinity), without refraction, terrain or light time.`}
    </p>}
    {showNight && sunFromBody && <>
      <SurfaceShadowNotice shadow={shadow} zh={zh} bodyName={bodyName} />
      <SurfaceShadowProbe shadow={shadow} zh={zh} handle={shadowProbe} />
    </>}
    {!sunFromBody && <p className="fine-print">{zh ? '只有在星历给出这个天体当前位置时才能显示昼夜。' : 'Day and night need the body\'s current position from the ephemerides.'}</p>}

    <p className="fine-print">
      {ellipsoid ? <>{zh ? `点为 IAU 地名辞典给出的中心坐标（东经为正），按辞典原样使用。昼夜、比例尺和虚线圈按三轴椭球 a = ${ellipsoid.a}、b = ${ellipsoid.b}、c = ${ellipsoid.c} 千米（a 指向 0°E，b 指向 90°E，c 为极半轴）计算，坐标视为辞典声明的${ellipsoid.latitude === 'planetographic' ? '行星面' : '行星中心'}坐标`
        : `Points are the centre coordinates of the IAU gazetteer (east positive), used as printed. Day and night, the scale bar and the dashed circles use the triaxial ellipsoid a = ${ellipsoid.a}, b = ${ellipsoid.b}, c = ${ellipsoid.c} km (a toward 0° E, b toward 90° E, c polar), the coordinates taken as ${ellipsoid.latitude}, as the gazetteer states`}
        {ellipsoid.source?.url ? <>{zh ? '（' : ' ('}<a href={ellipsoid.source.url} target="_blank" rel="noreferrer">{ellipsoid.source.title} ↗</a>{zh ? '）' : ')'}</> : null}{zh ? '。' : '.'}</>
        : zh ? '点为 IAU 地名辞典给出的中心坐标（东经为正），按辞典原样使用；本图把天体画成球体，标为行星图形坐标的纬度没有换算。'
        : 'Points are the centre coordinates of the IAU gazetteer (east positive), used as printed; the map draws the body as a sphere and does not convert planetographic latitudes.'}
      {ellipsoid && <>{' '}{zh ? '虚线圈上各点到中心的椭球测地距离为辞典直径的一半，只表示尺度，不是地貌轮廓。' : 'Each point of a dashed circle lies half the gazetteer\'s diameter from the centre along a geodesic of the ellipsoid; the circles show size only, not the outline.'}</>}
      {radius && <>{' '}{ellipsoid ? (zh ? `距离按平均半径 ${radius.km} 千米的球面计算` : `Distances use a sphere of the mean radius, ${radius.km} km`)
        : zh ? `虚线圈以辞典给出的直径围绕中心画出，只表示尺度，不是地貌轮廓。距离、比例尺和圆按平均半径 ${radius.km} 千米的球面计算` : `Dashed circles have the gazetteer's diameter about the centre and show size only, not the outline. Distances, the scale and the circles use a sphere of the mean radius, ${radius.km} km`}
        {radius.source?.url ? <>{zh ? '（' : ' ('}<a href={radius.source.url} target="_blank" rel="noreferrer">{radius.source.title} ↗</a>{zh ? '）' : ')'}</> : null}{zh ? '，不计扁率与地形。' : ', without flattening or terrain.'}</>}
    </p>
  </div>
}
