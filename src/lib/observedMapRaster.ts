// Pure helpers of the 2D measured-surface layer: the source pixel under a longitude and latitude, the reprojection of an
// equirectangular image onto any map whose projection can be inverted, and the probe read-out. No DOM: the browser side
// (`src/features/reference/ObservedMapLayer.tsx`) supplies the pixels and the inverse of the map's own projection, so
// the image is placed by exactly the projection the IAU labels, graticule and circles are drawn with.
//
// Grids are the pack's: 2:1 equirectangular, pixel-is-area, west edge -180°, row 0 at the north edge, east-positive.
// Nothing is filled or smoothed: a pixel shows the nearest source pixel, and a source pixel with alpha 0 stays empty.
import { createMapGridCache, GRID_BYTES_PER_PIXEL, LON_LAT_BYTES_PER_PIXEL, type MapPixelGrid } from '@dajiaohuang/orbcraft/gpu/eclipse-map'
import type { GeoProjection } from 'd3-geo'
import { OBSERVED_NO_DATA, probeObservedElevation } from './observedSurface.ts'

export type RgbaGrid = { width: number; height: number; data: ArrayLike<number> }
export type WritableRgba = { width: number; height: number; data: Uint8ClampedArray | Uint8Array }

/** Index of the source pixel that contains a point (pixel-is-area), or -1 for an invalid point. */
export function equirectPixelIndex(width: number, height: number, longitude: number, latitude: number) {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || latitude > 90 || latitude < -90 || !(width > 0 && height > 0)) return -1
  const wrapped = ((longitude + 180) % 360 + 360) % 360
  const column = Math.min(width - 1, Math.floor(wrapped / 360 * width))
  const row = Math.min(height - 1, Math.max(0, Math.floor((90 - latitude) / 180 * height)))
  return row * width + column
}

/**
 * Fills `out` (device pixels) with the source pixels under each pixel centre, `ratio` device pixels per CSS pixel;
 * `invert` takes CSS pixels to [longitude, latitude] (d3's `projection.invert`) and returns null or non-finite values
 * where the map shows nothing. Pixels outside the map are cleared; the caller also clips to the map's outline, since
 * some inverses answer beyond it. Returns the number of pixels written.
 */
export function reprojectEquirect(source: RgbaGrid, out: WritableRgba, ratio: number, invert: (pixel: [number, number]) => [number, number] | null | undefined) {
  const { width: sw, height: sh, data: src } = source
  const { width: ow, height: oh, data: dst } = out
  if (src.length < sw * sh * 4 || dst.length < ow * oh * 4 || !(ratio > 0)) throw new RangeError('Mismatched raster sizes')
  const pixel: [number, number] = [0, 0]
  let written = 0
  for (let y = 0; y < oh; y++) {
    pixel[1] = (y + 0.5) / ratio
    for (let x = 0; x < ow; x++) {
      pixel[0] = (x + 0.5) / ratio
      const o = (y * ow + x) * 4
      const point = invert(pixel)
      const index = point ? equirectPixelIndex(sw, sh, point[0], point[1]) : -1
      if (index < 0) { dst[o] = dst[o + 1] = dst[o + 2] = dst[o + 3] = 0; continue }
      const s = index * 4
      dst[o] = src[s]; dst[o + 1] = src[s + 1]; dst[o + 2] = src[s + 2]; dst[o + 3] = src[s + 3]
      written++
    }
  }
  return written
}

export { GRID_BYTES_PER_PIXEL, LON_LAT_BYTES_PER_PIXEL }

/**
 * Bytes all held grids together may take, from the browser's memory hint (GiB, `navigator.deviceMemory`, which reports
 * at most 8): 48 MiB at 8, 32 MiB at 4 or when the browser does not say, 16 MiB below. One grid with its longitudes may
 * take at most half of it, so the two layers' grids fit side by side: at 48 MiB the measured image's grid at rest on a
 * 2×/3× screen (≈ 600 000 px, 24 MB) is held, at 32 MiB it is not and that image is drawn by `projection.invert` per
 * pixel as before, while the shadow's grid (at most one device pixel per CSS pixel, 25 B/px) still is.
 */
export function observedGridBudget(deviceMemoryGiB?: number) {
  const MiB = 2 ** 20
  if (typeof deviceMemoryGiB !== 'number' || !(deviceMemoryGiB > 0)) return 32 * MiB
  return deviceMemoryGiB >= 8 ? 48 * MiB : deviceMemoryGiB >= 4 ? 32 * MiB : 16 * MiB
}

// Both layers use the same byte-accounted grid cache. Keep the last orientation at
// each device-pixel size so a drag does not retain an entire sequence of views.
const GRID_SLOTS = 4
const grids = createMapGridCache({ capacity: GRID_SLOTS, maxBytes: observedGridBudget(), maxShare: 0.5, onePerSize: true })
let holders = 0
let shadowHolders = 0
let idle: ReturnType<typeof setTimeout> | undefined

export function observedGridFits(pixels: number, lonLat = false) {
  return grids.fits(pixels, lonLat)
}

export function observedMapGrid(projection: GeoProjection, width: number, height: number, ratio: number) {
  return grids.grid(projection, undefined, { width, height, ratio })
}

export function heldObservedMapGrid(projection: GeoProjection, width: number, height: number, ratio: number) {
  return grids.peek(projection, undefined, { width, height, ratio })
}

export function observedGridLonLat(grid: MapPixelGrid) {
  return grids.lonLat(grid)
}

export function setObservedGridBudget(bytes: number) {
  grids.setBudget(Math.max(0, bytes))
}

export function observedGridStats() {
  return { grids: grids.size, bytes: grids.bytes, budget: grids.budget, holders, shadowHolders }
}

export function releaseObservedMapGrids() {
  grids.clear()
}

/**
 * A layer's hold on the shared grids, for as long as it is mounted; `shadow` while the eclipse layer draws over them,
 * which tells the measured image to make the grid both read. The grids go a moment after the last hold ends, so a
 * layer remounted at once (React's strict mode, a shadow that comes back with the next eclipse) finds them.
 */
export function retainObservedMapGrids(shadow = false, graceMs = 2000) {
  holders++
  if (shadow) shadowHolders++
  if (idle !== undefined) { clearTimeout(idle); idle = undefined }
  let released = false
  return () => {
    if (released) return
    released = true
    holders--
    if (shadow) shadowHolders--
    if (holders > 0) return
    idle = setTimeout(() => { idle = undefined; if (holders === 0) releaseObservedMapGrids() }, graceMs)
    ;(idle as { unref?: () => void }).unref?.()
  }
}

/** `reprojectEquirect` over a grid of the map's inverse (`observedMapGrid`) instead of an inverse per pixel. */
export function reprojectEquirectGrid(source: RgbaGrid, out: WritableRgba, grid: MapPixelGrid, lonLat: Float64Array = observedGridLonLat(grid)) {
  const { width: sw, height: sh, data: src } = source
  const { width: ow, height: oh, data: dst } = out
  if (src.length < sw * sh * 4 || dst.length < ow * oh * 4 || grid.width !== ow || grid.height !== oh || lonLat.length !== 2 * ow * oh) throw new RangeError('Mismatched raster sizes')
  let written = 0
  for (let i = 0, o = 0; i < ow * oh; i++, o += 4) {
    const index = grid.valid[i] ? equirectPixelIndex(sw, sh, lonLat[2 * i], lonLat[2 * i + 1]) : -1
    if (index < 0) { dst[o] = dst[o + 1] = dst[o + 2] = dst[o + 3] = 0; continue }
    const s = index * 4
    dst[o] = src[s]; dst[o + 1] = src[s + 1]; dst[o + 2] = src[s + 2]; dst[o + 3] = src[s + 3]
    written++
  }
  return written
}

/**
 * How the measured image is reprojected on a map that is not a plain plate carrée:
 * - 'held': a grid of this projection and raster is already held (the eclipse layer drew over it): read it;
 * - 'shared': the eclipse layer is on and draws at this raster's size: make the grid once for both;
 * - 'grid': no one else needs it, but making it is cheaper than inverting per pixel for this view;
 * - 'invert': `projection.invert` per pixel, with no memory beyond the image (also when a grid would not fit).
 * Measured on this machine (.local/dual-map/bench-reproject.log): a fresh grid is about 2× faster than per-pixel inverses
 * for the azimuthal views, but 1.4–1.7× slower for Mollweide (the grid then inverts twice: once for the directions,
 * once for d3's exact longitudes); a held grid is 4–7× faster. The chooser starts from that and follows this browser's
 * own times: ns per pixel, averaged, with the other path tried again every `EXPLORE` fresh draws of a view.
 */
export type ReprojectPath = 'held' | 'shared' | 'grid' | 'invert'
const GRID_FIRST = new Set(['orthographic', 'stereographic', 'azimuthal-equidistant', 'azimuthal-equal-area', 'gnomonic'])
const EXPLORE = 24
export function createReprojectChooser() {
  const seen = new Map<string, { grid?: number; invert?: number; draws: number; noClosedForm?: boolean }>()
  const at = (view: string) => { let s = seen.get(view); if (!s) seen.set(view, s = { draws: 0 }); return s }
  return {
    /** The fresh path for a view: 'grid' or 'invert'. */
    pick(view: string): 'grid' | 'invert' {
      const s = at(view)
      s.draws++
      if (s.noClosedForm) return 'invert'
      const preferred: 'grid' | 'invert' = s.grid !== undefined && s.invert !== undefined ? (s.grid <= s.invert ? 'grid' : 'invert') : GRID_FIRST.has(view) ? 'grid' : 'invert'
      if (s.draws % EXPLORE === 0) return preferred === 'grid' ? 'invert' : 'grid'
      return preferred
    },
    /** Records a fresh draw's time; a grid that fell back to `projection.invert` rules the grid out for the view. */
    record(view: string, path: 'grid' | 'invert', ms: number, pixels: number, gridMethod?: MapPixelGrid['method']) {
      const s = at(view)
      if (path === 'grid' && gridMethod === 'invert') { s.noClosedForm = true; return }
      const nsPerPixel = ms * 1e6 / Math.max(1, pixels)
      const previous = s[path]
      s[path] = previous === undefined ? nsPerPixel : previous * 0.7 + nsPerPixel * 0.3
    },
    state(view: string) { return { ...at(view) } },
  }
}
const chooser = createReprojectChooser()

/**
 * The measured image over the map at `ratio` device pixels per CSS pixel (`out` is the raster), by the cheapest path
 * that keeps the bytes of `reprojectEquirect` (but for pixels whose point lies exactly on an edge between two source
 * pixels, equally near): see `ReprojectPath`. `shadow` says whether the eclipse layer draws at this same raster.
 */
export function reprojectObserved(source: RgbaGrid, out: WritableRgba, projection: GeoProjection, view: string, ratio: number,
  options: { shadow?: boolean; now?: () => number; chooser?: ReturnType<typeof createReprojectChooser> } = {}) {
  const now = options.now ?? (() => performance.now())
  const choose = options.chooser ?? chooser
  const { width: w, height: h } = out
  const started = now()
  const heldGrid = heldObservedMapGrid(projection, w, h, ratio)
  if (heldGrid && observedGridFits(w * h, true)) {
    const written = reprojectEquirectGrid(source, out, heldGrid, observedGridLonLat(heldGrid))
    return { path: 'held' as ReprojectPath, written, ms: now() - started, method: heldGrid.method }
  }
  const fits = observedGridFits(w * h, true)
  const shared = fits && !!options.shadow
  const fresh = shared ? 'grid' : fits ? choose.pick(view) : 'invert'
  if (fresh === 'grid') {
    const grid = observedMapGrid(projection, w, h, ratio)
    const written = reprojectEquirectGrid(source, out, grid, observedGridLonLat(grid))
    const ms = now() - started
    if (!shared) choose.record(view, 'grid', ms, w * h, grid.method)
    return { path: (shared ? 'shared' : 'grid') as ReprojectPath, written, ms, method: grid.method }
  }
  const invert = projection.invert!.bind(projection)
  const written = reprojectEquirect(source, out, ratio, pixel => invert(pixel) as [number, number] | null)
  const ms = now() - started
  if (fits) choose.record(view, 'invert', ms, w * h)
  return { path: 'invert' as ReprojectPath, written, ms, method: undefined }
}

/** For a map in plate carrée without rotation (d3 `geoEquirectangular`, rotate [0, 0, 0]): where the whole image goes,
 * in CSS pixels, from the projection's scale and translate. Null for anything else (draw by `reprojectEquirect`). */
export function equirectPlacement(projection: { scale(): number; translate(): [number, number]; rotate(): number[] }, kind: string) {
  if (kind !== 'equirectangular') return null
  const rotation = projection.rotate()
  if (rotation.some(angle => Math.abs(angle) > 1e-9)) return null
  const scale = projection.scale()
  const [tx, ty] = projection.translate()
  if (!(scale > 0) || !Number.isFinite(tx) || !Number.isFinite(ty)) return null
  return { x: tx - scale * Math.PI, y: ty - scale * Math.PI / 2, width: 2 * scale * Math.PI, height: scale * Math.PI }
}

/** Render resolution of the layer: device pixels per CSS pixel, lowered while the map moves and capped by a pixel budget. */
export function observedMapRatio(devicePixelRatio: number, cssWidth: number, cssHeight: number, moving: boolean, budget = moving ? 120_000 : 600_000) {
  const wanted = Math.min(2, Math.max(0.25, Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1)) * (moving ? 0.5 : 1)
  const area = Math.max(1, cssWidth * cssHeight)
  return Math.max(0.25, Math.min(wanted, Math.sqrt(budget / area)))
}

/** Keep shadow raster dimensions identical for both the draw and the optional idle preparation. */
export function shadowRasterSize(dpr: number, width: number, height: number, moving: boolean) {
  const ratio = Math.min(1, observedMapRatio(dpr, width, height, moving))
  return { w: Math.max(1, Math.round(width * ratio)), h: Math.max(1, Math.round(height * ratio)), ratio }
}

/** On a stationary eclipsed map the first clock tick is sharp. A second tick can switch to half density.
 * Prepare that smaller grid in idle time only if both sizes fit together, allowing even for a nonanalytic
 * projection's extra lon/lat table. Never evict the visible image or allocate a transient oversize grid. */
export function prepareShadowPlayback(projection: GeoProjection, dpr: number, width: number, height: number) {
  const full = shadowRasterSize(dpr, width, height, false)
  const { w, h } = shadowRasterSize(dpr, width, height, true)
  if (w === full.w && h === full.h) return
  if (!heldObservedMapGrid(projection, full.w, full.h, full.w / width)) return
  if (heldObservedMapGrid(projection, w, h, w / width)) return
  if (grids.size >= GRID_SLOTS || !grids.fits(w * h, true)) return
  if (grids.bytes + w * h * (GRID_BYTES_PER_PIXEL + LON_LAT_BYTES_PER_PIXEL) > grids.budget) return
  observedMapGrid(projection, w, h, w / width)
}

export type ObservedProbe = {
  longitude: number
  latitude: number
  /** The colour pixel, or 'no-data' (alpha 0), or null when no image pixels are at hand. */
  colour: readonly [number, number, number] | 'no-data' | null
  /** Width of the colour level read, 0 when none. */
  colourWidth: number
  /** Metres above the layer's datum; null for a gap, undefined when no elevation level is at hand. */
  elevation: number | null | undefined
  elevationWidth: number
}

/** What the map shows at a point: the source values, unchanged. Longitude is wrapped to (-180, 180]. */
export function observedProbe(longitude: number, latitude: number, image: RgbaGrid | null, elevation: { level: { width: number; height: number }; samples: Int16Array } | null): ObservedProbe | null {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || Math.abs(latitude) > 90) return null
  const lon = ((longitude + 180) % 360 + 360) % 360 - 180
  let colour: ObservedProbe['colour'] = null
  if (image) {
    const index = equirectPixelIndex(image.width, image.height, lon, latitude)
    if (index >= 0) {
      const s = index * 4
      colour = image.data[s + 3] === 0 ? 'no-data' : [image.data[s], image.data[s + 1], image.data[s + 2]] as const
    }
  }
  const value = elevation ? probeObservedElevation(elevation.level, elevation.samples, lon, latitude) : undefined
  return {
    longitude: lon === -180 ? 180 : lon, latitude, colour, colourWidth: image?.width ?? 0,
    elevation: value === OBSERVED_NO_DATA ? null : value, elevationWidth: elevation?.level.width ?? 0,
  }
}
