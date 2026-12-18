import { useState } from 'react'
import { saturnRingSource } from '@dajiaohuang/orbcraft/solar/surface'
import { useI18n } from '../i18n/context'
import { bodyDisplayName } from '../lib/bodyNames'
import type { CelestialBody } from '../types'
import { observedFirstSentence, observedGapNote, observedSnapshot, type ObservedProductNote } from '../lib/observedSurface'
import type { ObservedElevationState, ObservedImageState, ObservedLayerState, ObservedState } from '../lib/observedSurfaceLoader'

type Text = { en: string; zh: string }
const NOTE: Record<ObservedProductNote, Text> = {
  radar: { en: 'Radar, not visible light', zh: '雷达回波，不是可见光' },
  'near-infrared': { en: 'Near-infrared, not visible colour', zh: '近红外，不是可见光颜色' },
  monochrome: { en: 'Monochrome', zh: '单色' },
  'enhanced-colour': { en: 'Enhanced or false colour', zh: '增强或假彩色' },
  'approximate-natural-colour': { en: 'Approximate natural colour', zh: '近似自然色' },
  snapshot: { en: 'One-rotation snapshot', zh: '一次自转的快照' },
}
const LIMIT: Record<ObservedState['limit']['imageLimit'], Text> = {
  quality: { en: 'render quality', zh: '渲染质量档' },
  'device-memory': { en: 'reported device memory', zh: '设备内存' },
  'texture-size': { en: 'largest texture this GPU accepts', zh: '此 GPU 的最大纹理' },
}

const LINK: React.CSSProperties = { color: 'var(--oc-accent-text, var(--oc-text))', textDecoration: 'underline' }
// Touch targets of at least 44 px; the folded part scrolls inside a height cap so that the notice never covers a phone screen.
const SUMMARY: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '6px 10px', cursor: 'pointer', listStyle: 'none', touchAction: 'manipulation', userSelect: 'none' }
const SUB_SUMMARY: React.CSSProperties = { minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer', touchAction: 'manipulation' }
const CLIP: React.CSSProperties = { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const CHEVRON: React.CSSProperties = { flex: '0 0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 36, lineHeight: 1.2 }
const BODY_SCROLL: React.CSSProperties = { overflowY: 'auto', overscrollBehavior: 'contain', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch', padding: '0 10px 10px' }
const BODY_OVERLAY: React.CSSProperties = { ...BODY_SCROLL, maxHeight: 'min(46dvh, 20rem)' }
const BODY_INLINE: React.CSSProperties = { ...BODY_SCROLL, maxHeight: 'min(60dvh, 28rem)' }
const percent = (fraction: number | null) => fraction === null ? null : `${(fraction * 100).toFixed(fraction > 0 && fraction < 0.001 ? 3 : 2)}%`
const size = (width: number) => `${width} × ${width / 2}`
const host = (url: string) => { try { return new URL(url).host } catch { return url } }

function Layer({ title, layer, zh, children }: { title: string; layer: ObservedLayerState; zh: boolean; children?: React.ReactNode }) {
  const lang = zh ? 'zh' : 'en'
  const showing = layer.width > 0
  const heading = layer.loadingWidth > 0 && layer.loadingWidth !== layer.width
  return (
    <div data-observed-layer={title}>
      <b>{title}</b>{' '}
      {showing ? <span>{size(layer.width)} px</span> : <span>{zh ? '尚未载入' : 'not loaded'}</span>}
      {heading && <span> · {zh ? `读取 ${size(layer.loadingWidth)}` : `reading ${size(layer.loadingWidth)}`}</span>}
      {layer.goalWidth > layer.width && !heading && <span> · {zh ? `目标 ${size(layer.goalWidth)}` : `up to ${size(layer.goalWidth)}`}</span>}
      {layer.failed && <span role="alert"> · {zh ? `未能载入 ${size(layer.failed.width)}（保留已有层级）：` : `could not load ${size(layer.failed.width)} (kept the previous level): `}{layer.failed.message}</span>}
      {children}
      <br />
      <small>{layer.notes.map(note => NOTE[note][lang]).join(' · ')}</small>
    </div>
  )
}

/** The observing window of a one-rotation snapshot (OPAL giant planets): archived, not live. */
function Snapshot({ description, zh }: { description: string; zh: boolean }) {
  const snapshot = observedSnapshot(description)
  if (!snapshot) return null
  return <span data-observed-snapshot={snapshot.window}>
    <br /><small>{zh
      ? `观测快照${snapshot.rotation ? ` ${snapshot.rotation}` : ''}：${snapshot.window}。这是一次自转的存档观测，不是实时或当前的天气；云带和风暴会在数周至数年内变化。`
      : `Observed snapshot${snapshot.rotation ? ` ${snapshot.rotation}` : ''}: ${snapshot.window}. An archived observation of one rotation, not live or current weather; belts and storms change over weeks to years.`}</small>
  </span>
}

/** What the colour layer can say about gaps. A transparency count is a measurement only where the levels carry per-pixel
 * alpha (`mask` 'alpha', or alpha 0 was actually found); a pack without a mask says 0 whatever the source left black, so
 * there the description's own statement is printed instead and no near-black pixel is ever taken for a gap. */
function Gaps({ description, measured, zh }: { description: string; measured: number | null; zh: boolean }) {
  const note = observedGapNote(description)
  const stated = note.stated
  const masked = note.mask === 'alpha' || (measured !== null && measured > 0)
  const where = stated?.where ? (zh ? `（${stated.where}）` : ` (${stated.where})`) : ''
  const share = stated?.percent === undefined ? null : `${stated.approximate ? (zh ? '约 ' : 'about ') : ''}${stated.percent}%`
  let line: string | null = null
  if (stated && share) {
    line = masked
      ? (zh ? `缺测：出处说明 ${share} 的像素没有数据，图层使用观测掩膜保留空白${where}。` : `Gaps: the source states ${share} of pixels have no data, the coverage mask leaves these areas transparent${where}.`)
      : (zh ? `缺测：出处说明${stated.approximate ? '约 ' : ' '}${stated.percent}% 的像素没有数据${where}。本图包没有逐像素掩膜，这些像素保持黑色、未填充，无法与真实暗面区分。`
        : `Gaps: the source states ${share} of pixels have no data${where}. This pack has no per-pixel mask, so they stay black (not filled) and cannot be told from a dark surface.`)
  } else if (stated && !masked) {
    line = zh ? '缺测：出处说明若有缺测则保持黑色、未填充；本图包没有逐像素掩膜，不会标出。'
      : 'Gaps: the source says any gaps are left black, not filled; this pack has no per-pixel mask, so none is flagged.'
  } else if (!masked) {
    line = zh ? '此图包没有逐像素掩膜：缺测区域（如有）不会被标出，因此不给出无数据比例。'
      : 'This pack has no per-pixel mask: gaps, if any, are not flagged, so no no-data share is given.'
  } else if (measured !== null) {
    line = zh ? `无数据 ${percent(measured)}（不填充）` : `${percent(measured)} no data (not filled)`
  }
  if (!line) return null
  // A stated share replaces the measurement: at coarse levels a texel can straddle the mask edge.
  return <span data-observed-gaps={masked ? 'alpha' : 'none'} data-observed-stated-gaps={share ? stated?.percent : ''}>
    {masked && !share ? <span> · {line}</span> : <><br /><small>{line}</small></>}
  </span>
}

/** Source, product type, resolution and missing data of the measured surface drawn on a body. On the 3D canvas it floats
 * bottom left (`placement` 'overlay'); under the 2D map it sits in the flow ('inline'). */
export function ObservedSurfaceNotice({ state, body, bodyName: givenName, onClouds, style, placement = 'overlay' }: {
  state: ObservedState | null | undefined
  body?: CelestialBody | null
  /** The name to print when no registry body is at hand (the 2D map). */
  bodyName?: string
  onClouds?: (enabled: boolean) => void
  style?: React.CSSProperties
  placement?: 'overlay' | 'inline'
}) {
  const { language } = useI18n()
  const zh = language === 'zh'
  const [open, setOpen] = useState(false)
  if (!state || (!body && !givenName) || state.status === 'pending') return null
  const bodyName = body ? bodyDisplayName(body, language) : givenName!
  const image: ObservedImageState | undefined = state.image
  const elevation: ObservedElevationState | undefined = state.elevation
  const clouds = state.clouds
  const base: React.CSSProperties = placement === 'overlay'
    ? {
      position: 'absolute', left: 12, bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))', zIndex: 3,
      width: 'min(340px, calc(100% - 24px))', maxHeight: 'calc(100% - 24px)', boxSizing: 'border-box', overflow: 'hidden',
      margin: 0, fontSize: 11, lineHeight: 1.5, padding: 0, borderRadius: 6,
      // The class's own tint is for the sidebar; over a globe the text needs a panel.
      background: 'rgba(6, 10, 14, 0.92)', ...style,
    }
    : { position: 'static', fontSize: 11, lineHeight: 1.5, minWidth: 0, padding: 0, overflow: 'hidden', ...style }
  if (state.status === 'unavailable') return null
  if (state.status === 'error') {
    return (
      <aside className="model-note observed-surface-notice" data-testid="observed-surface-notice" data-status="error" style={{ ...base, padding: '8px 10px' }} role="status">
        <b>{zh ? `${bodyName}：实测表面图不可用` : `${bodyName}: measured surface unavailable`}</b>
        <p>{zh ? '继续显示天体标记的颜色。' : 'The marker colour stays.'} {state.message}</p>
      </aside>
    )
  }
  const gaps = elevation ? percent(elevation.noDataFraction) : null
  const title = zh ? `${bodyName} · ${image?.notes.includes('snapshot') ? '观测快照' : '实测表面'}` : `${bodyName} · ${image?.notes.includes('snapshot') ? 'observed snapshot' : 'measured surface'}`
  const credit = image?.credit ?? elevation?.credit
  return (
    <aside className="model-note observed-surface-notice" data-testid="observed-surface-notice" data-status={state.status} data-open={open ? 'true' : 'false'} style={base}>
      <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
        {/* The summary is the touch target (44 px) and always shows the body, the level and the credit; the rest folds away. */}
        <summary style={SUMMARY}>
          <span style={{ flex: '1 1 auto', minWidth: 0 }}>
            <b style={CLIP}>
              {title}
              {image && image.width > 0 ? ` · ${image.width} px` : ''}
              {!!clouds?.width && (zh ? ' · 2001 年云图' : ' · 2001 clouds')}
              {state.status === 'loading' ? (zh ? ' · 载入中' : ' · loading') : ''}
            </b>
            {credit && <small style={{ ...CLIP, display: 'block', opacity: 0.85 }} title={credit}>{zh ? '署名：' : 'Credit: '}{credit}</small>}
          </span>
          <span aria-hidden="true" style={CHEVRON}>{open ? '▾' : '▸'}<small>{open ? (zh ? '收起' : 'Hide') : (zh ? '展开' : 'Details')}</small></span>
        </summary>
        <div style={placement === 'overlay' ? BODY_OVERLAY : BODY_INLINE} data-observed-body>
          {clouds && onClouds && <div data-observed-clouds>
            <label style={{display:'flex', gap:8, minHeight:44, alignItems:'center', cursor:'pointer'}}>
              <input type="checkbox" checked={clouds.enabled} onChange={event => onClouds(event.currentTarget.checked)} />
              <b>{zh ? '云层合成图 · 2001 年' : 'Cloud composite · 2001'}</b>
              {clouds.width > 0 && <span>{size(clouds.width)} px</span>}
            </label>
            <small>{clouds.failed && clouds.enabled
              ? (zh ? '未能载入云图。' : 'Cloud layer unavailable.')
              : clouds.enabled && !clouds.width && !clouds.loadingWidth
                ? (zh ? '放大地球后按画质上限加载。' : 'Zoom in to load within the image limit.')
                : (zh ? 'NASA 多日观测合成。云高与投影为示意，不随日期变化。' : 'NASA observations span several days. Cloud height and shadows are illustrative. The pattern is fixed.')}</small>
          </div>}
          {image && (
            <Layer title={zh ? '颜色图' : 'Colour image'} layer={image} zh={zh}>
              <Gaps description={image.description} measured={image.noDataFraction} zh={zh} />
              <br /><small>{observedFirstSentence(image.description)}</small>
              <Snapshot description={image.description} zh={zh} />
            </Layer>
          )}
          {elevation && (
            <Layer title={zh ? '高程' : 'Elevation'} layer={elevation} zh={zh}>
              {gaps && <span> · {zh ? `缺测 ${gaps}` : `${gaps} no data`}</span>}
              <br /><small>{zh ? '基准：' : 'Datum: '}{elevation.datum}</small>
            </Layer>
          )}
          {!elevation && <small>{zh ? '此图包未提供全球高程。' : 'This pack provides no global elevation for this body.'}</small>}
          {body?.id === 'saturn' && placement === 'overlay' && (
            <p><small>
              {zh ? '土星环色带取自卡西尼影像，透光率与环影为近似模拟。' : 'Ring colours from Cassini. Transmission and shadows are approximations.'}{' '}
              <a href={saturnRingSource.url} target="_blank" rel="noreferrer" style={LINK}>{saturnRingSource.image}</a>
              {' · '}{saturnRingSource.credit}
            </small></p>
          )}
          <p>
            <small>
              {zh ? '读取上限（' : 'Level cap ('}{LIMIT[state.limit.imageLimit][zh ? 'zh' : 'en']}{zh ? '）：' : '): '}
              {size(state.limit.imageWidth)} px
            </small>
          </p>
          {image && (
            <details>
              <summary style={SUB_SUMMARY}>{zh ? '来源与完整说明' : 'Source and full description'}</summary>
              <p><small>
                <a href={image.sourceUrl} target="_blank" rel="noreferrer" style={LINK}>{host(image.sourceUrl)}</a> · <a href={image.licenseUrl} target="_blank" rel="noreferrer" style={LINK}>{zh ? '使用条款' : 'terms'}</a><br />
                {image.credit}<br />{image.description}
              </small></p>
              {clouds && <p><small>
                <a href={clouds.sourceUrl} target="_blank" rel="noreferrer" style={LINK}>{host(clouds.sourceUrl)}</a><br />
                {clouds.credit}<br />{clouds.description}
              </small></p>}
              {elevation && <p><small>
                <a href={elevation.sourceUrl} target="_blank" rel="noreferrer" style={LINK}>{host(elevation.sourceUrl)}</a><br />
                {elevation.credit}<br />{elevation.description}
              </small></p>}
            </details>
          )}
        </div>
      </details>
    </aside>
  )
}
