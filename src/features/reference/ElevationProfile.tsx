// The measured elevation along the great-circle route between the two chosen surface features (the route and distance
// the map reports above it). Read from the elevation layer of the shared surface pack at the level the map has loaded;
// gaps stay gaps. See src/lib/elevationProfile.ts for what the profile is and is not.
import { useMemo, useState } from 'react'
import type { SolarElevation } from '@dajiaohuang/orbcraft/solar/surface'
import { elevationProfile, type ElevationProfile as Profile } from '../../lib/elevationProfile'

type Props = {
  start: { lon: number; lat: number }
  end: { lon: number; lat: number }
  radiusM: number
  elevation: SolarElevation | null
  /** The elevation layer is on and the pack may still be loading it. */
  loading: boolean
  zh: boolean
}

const W = 600, H = 150, PAD_L = 8, PAD_R = 8, PAD_T = 10, PAD_B = 18

const metres = (value: number, zh: boolean) => `${Math.round(value).toLocaleString(zh ? 'zh-CN' : 'en-US')} ${zh ? '米' : 'm'}`
const km = (value: number, zh: boolean) => `${value.toLocaleString(zh ? 'zh-CN' : 'en-US', { maximumFractionDigits: value < 100 ? 1 : 0 })} ${zh ? '千米' : 'km'}`
const degrees = (lon: number, lat: number) => `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'} ${(((lon % 360) + 360) % 360).toFixed(2)}°E`

export function ElevationProfile({ start, end, radiusM, elevation, loading, zh }: Props) {
  const [cursor, setCursor] = useState<number | null>(null)
  const profile = useMemo(() => elevation ? elevationProfile([start.lon, start.lat], [end.lon, end.lat], radiusM, elevation) : null, [elevation, start.lon, start.lat, end.lon, end.lat, radiusM])
  if (!elevation) {
    return <p className="fine-print" role="status" data-testid="elevation-profile-missing">
      {loading
        ? (zh ? '正在读取沿线高程……' : 'Reading the elevation along the route…')
        : (zh ? '沿线高程需要图包里这个天体的实测高程层；它在“实测”图层打开且图包带有该天体高程时读取。' : 'The elevation along the route needs the measured elevation layer of the surface pack for this body; it is read when the measured layer is on and the pack has one.')}
    </p>
  }
  if (typeof profile === 'string' || !profile) {
    const reason = profile === 'antipodal' ? (zh ? '两点互为对跖点，大圆路线不唯一，不画剖面。' : 'The two points are antipodal, so the great-circle route is not unique; no profile is drawn.')
      : profile === 'same-point' ? (zh ? '请选择两个不同的地名。' : 'Choose two different features.')
        : (zh ? '这个高程层或半径无法用于剖面。' : 'This elevation layer or radius cannot be used for a profile.')
    return <p className="fine-print" role="status">{reason}</p>
  }
  return <ProfileChart profile={profile} datum={elevation.datum} width={elevation.level.width} cursor={cursor} onCursor={setCursor} zh={zh} />
}

function ProfileChart({ profile, datum, width, cursor, onCursor, zh }: { profile: Profile; datum: string; width: number; cursor: number | null; onCursor: (index: number | null) => void; zh: boolean }) {
  const { points, minM, maxM } = profile
  const geometry = useMemo(() => {
    if (minM === null || maxM === null) return null
    const span = Math.max(1, maxM - minM)
    const x = (distance: number) => PAD_L + distance / profile.lengthM * (W - PAD_L - PAD_R)
    const y = (value: number) => PAD_T + (1 - (value - minM) / span) * (H - PAD_T - PAD_B)
    const runs: string[] = []
    let run: string[] = []
    for (const point of points) {
      if (point.elevation === null) { if (run.length) runs.push(run.join(' ')); run = []; continue }
      run.push(`${x(point.distanceM).toFixed(1)},${y(point.elevation).toFixed(1)}`)
    }
    if (run.length) runs.push(run.join(' '))
    return { x, y, runs }
  }, [points, minM, maxM, profile.lengthM])
  const point = cursor === null ? null : points[cursor]
  const move = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const fraction = (event.clientX - box.left) / box.width
    onCursor(Math.max(0, Math.min(points.length - 1, Math.round(((fraction * W) - PAD_L) / (W - PAD_L - PAD_R) * (points.length - 1)))))
  }
  const onKey = (event: React.KeyboardEvent) => {
    const step = event.shiftKey ? 10 : 1
    if (event.key === 'ArrowRight') { event.preventDefault(); onCursor(Math.min(points.length - 1, (cursor ?? -1) + step)) }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); onCursor(Math.max(0, (cursor ?? points.length) - step)) }
    else if (event.key === 'Home') { event.preventDefault(); onCursor(0) }
    else if (event.key === 'End') { event.preventDefault(); onCursor(points.length - 1) }
    else if (event.key === 'Escape') onCursor(null)
  }
  return <div className="surface-map-profile" data-testid="elevation-profile" data-samples={points.length} data-gaps={profile.gaps}>
    <p className="surface-map-profile-title"><strong>{zh ? '沿线高程剖面' : 'Elevation profile along the route'}</strong></p>
    {geometry ? <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="slider" tabIndex={0} aria-valuemin={0} aria-valuemax={points.length - 1} aria-valuenow={cursor ?? undefined}
      aria-valuetext={point ? `${km(point.distanceM / 1000, zh)}: ${point.elevation === null ? (zh ? '无数据' : 'no data') : metres(point.elevation, zh)}` : undefined}
      aria-label={zh ? '高程剖面，左右方向键读取沿线各点' : 'Elevation profile; arrow keys read points along the route'}
      onPointerMove={move} onPointerDown={move} onPointerLeave={() => onCursor(null)} onKeyDown={onKey} onBlur={() => onCursor(null)} style={{ touchAction: 'pan-y', maxHeight: 190 }}>
      <line className="surface-map-profile-axis" x1={PAD_L} x2={W - PAD_R} y1={H - PAD_B} y2={H - PAD_B} />
      {geometry.runs.map((run, index) => run.includes(' ')
        ? <polyline key={index} className="surface-map-profile-line" points={run} />
        : <circle key={index} className="surface-map-profile-dot" cx={run.split(',')[0]} cy={run.split(',')[1]} r={1.6} />)}
      {points.map((p, index) => p.elevation === null && <line key={index} className="surface-map-profile-gap" x1={geometry.x(p.distanceM)} x2={geometry.x(p.distanceM)} y1={PAD_T} y2={H - PAD_B} />)}
      {point && <>
        <line className="surface-map-profile-cursor" x1={geometry.x(point.distanceM)} x2={geometry.x(point.distanceM)} y1={PAD_T} y2={H - PAD_B} />
        {point.elevation !== null && <circle className="surface-map-profile-dot" cx={geometry.x(point.distanceM)} cy={geometry.y(point.elevation)} r={3} />}
      </>}
      <text className="surface-map-profile-label" x={PAD_L} y={H - 4}>0</text>
      <text className="surface-map-profile-label" x={W - PAD_R} y={H - 4} textAnchor="end">{km(profile.lengthM / 1000, zh)}</text>
      <text className="surface-map-profile-label" x={PAD_L + 2} y={PAD_T + 8}>{metres(maxM!, zh)}</text>
      <text className="surface-map-profile-label" x={PAD_L + 2} y={H - PAD_B - 3}>{metres(minM!, zh)}</text>
    </svg> : <p className="fine-print" role="status">{zh ? '沿线所有样本都没有高程数据。' : 'Every sample along the route is a gap in the elevation layer.'}</p>}
    <p className="surface-map-result" role="status" data-testid="elevation-profile-readout">
      {point
        ? <>{zh ? '距起点' : 'From the start'} {km(point.distanceM / 1000, zh)} · {degrees(point.lon, point.lat)} · {point.elevation === null ? (zh ? '此处高程无数据' : 'no elevation data here') : <>{zh ? '高程' : 'elevation'} <strong>{metres(point.elevation, zh)}</strong></>}</>
        : (zh ? '把指针移到剖面上，或聚焦后用方向键，读出沿线各点。' : 'Point at the profile, or focus it and use the arrow keys, to read points along the route.')}
    </p>
    <p className="fine-print">
      {minM !== null && maxM !== null && <>{zh ? `最低 ${metres(minM, zh)}，最高 ${metres(maxM, zh)}，落差 ${metres(maxM - minM, zh)}；累计上升 ${metres(profile.riseM, zh)}、下降 ${metres(profile.fallM, zh)}（随采样间隔变化）。` : `Lowest ${metres(minM, zh)}, highest ${metres(maxM, zh)}, range ${metres(maxM - minM, zh)}; summed rises ${metres(profile.riseM, zh)} and falls ${metres(profile.fallM, zh)} (these depend on the sample spacing).`}{' '}</>}
      {zh
        ? `${points.length} 个样本，间隔 ${km(profile.spacingM / 1000, zh)}，其中 ${profile.gaps} 个无数据；层级宽 ${width} 像元（赤道一个像元约 ${km(profile.cellM / 1000, zh)}）；基准：${datum}。每个值是该点所在像元的原值，不做插值，空缺处不连线。路线是平均半径球面上的大圆弧，与上面的距离相同，不是沿椭球的测地线，也不是实地测量的路径。`
        : `${points.length} samples, ${km(profile.spacingM / 1000, zh)} apart, ${profile.gaps} of them without data; the level is ${width} cells wide (one equator cell is about ${km(profile.cellM / 1000, zh)}); datum: ${datum}. Each value is the unchanged value of the cell holding that point, with no interpolation and no line across gaps. The route is the great-circle arc on the sphere of the mean radius, the same as the distance above, not a geodesic of the ellipsoid and not a surveyed path.`}
    </p>
  </div>
}
