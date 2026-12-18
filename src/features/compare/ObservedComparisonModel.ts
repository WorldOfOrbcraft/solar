// Pure rules of the observed-sphere comparison on the compare page (no DOM, no network, no GPU): which radius a body is
// drawn from, how the spheres are laid out at one linear scale, what each body is shown as, and the disc parameters.
//
// The radius priority is the one the 3D globes use (src/lib/observedBodies.ts): Solar's own cited table first, then the
// radius this page's own table prints (the reviewed Solar content pack), then Orbcraft's Solar System catalog with the
// source it names. Nothing is written back anywhere. Bodies are drawn as spheres of that one radius at one scale:
// shape models, rings, atmospheres and clouds are not drawn, and a body that would be under one CSS pixel is not drawn
// but named outside the figure with its size at this scale.
import type { CelestialBody } from '../../types'
import { canCarryObservedSurface, observedGlobeRadius, type ObservedRadius } from '../../lib/observedBodies.ts'
import type { ObservedState } from '../../lib/observedSurfaceLoader.ts'

/** The most bodies the page compares (its picker's limit). */
export const MAX_SPHERES = 6
/** Below this on-screen diameter (CSS pixels) a body is not drawn. */
export const MIN_DRAWN_DIAMETER = 1

export type SphereRadius = Omit<ObservedRadius, 'origin'> & {
  /** 'solar': Solar's own table. 'solar-pack': the mean radius this page's table prints. 'orbcraft-catalog': the shared catalog. */
  origin: 'solar' | 'solar-pack' | 'orbcraft-catalog'
}

/** The kinds the Solar content pack uses for a body, as the registry's kinds that can carry a measured surface. */
export function sphereBodyKind(type: string | undefined): CelestialBody['kind'] | undefined {
  switch (type) {
    case 'planet': return 'planet'
    case 'moon': return 'moon'
    case 'dwarf-planet': return 'dwarfPlanet'
    case 'asteroid': return 'asteroid'
    default: return undefined
  }
}

export type SphereBody = {
  id: string
  /** The pack entity's type (`planet`, `moon`, `dwarf-planet`, `asteroid`, `comet`, ...). */
  type?: string
  naifId?: number
  /** Solar's own cited table (src/data/physical.ts). */
  tableKm?: number
  /** The mean radius the page's table prints for this body (Solar content pack). */
  factKm?: number
}

type Catalog = Parameters<typeof observedGlobeRadius>[1]

/** The radius a body is drawn from, with where it comes from; null when none of the three sources states one. */
/** `catalog` defaults to the catalog `observedBodies` has loaded (none until a body needs it); pass one to check against. */
export function sphereRadius(body: SphereBody, catalog?: Catalog): SphereRadius | null {
  const own = observedGlobeRadius({ id: body.id, naifId: body.naifId, radiusKm: body.tableKm }, catalog)
  if (own?.origin === 'solar') return own as SphereRadius
  if (body.factKm && body.factKm > 0) return { km: body.factKm, origin: 'solar-pack' }
  return own as SphereRadius | null
}

/** Whether the body's kind can carry a measured global image (the pack's own test; stars and comets never do). */
export function sphereCanCarry(body: Pick<SphereBody, 'type'>) {
  const kind = sphereBodyKind(body.type)
  return kind !== undefined && canCarryObservedSurface({ kind })
}

// ---------------------------------------------------------------- layout

export type LayoutItem = { id: string; radiusKm: number | null }
export type LayoutOptions = {
  /** Width of the figure in CSS pixels. */
  width: number
  /** The largest body's diameter when everything fits one row (default 176). */
  maxDiameter?: number
  /** The smallest that row-fitting may shrink it to (default 96). */
  minDiameter?: number
  gap?: number
  /** The narrowest a cell gets, so that its label fits under a small body (default 92). */
  cellMin?: number
  /** Height reserved under each row for the labels (default 112). */
  labelHeight?: number
}
export type LayoutCell = {
  id: string
  row: number
  /** The cell's left edge and width; the label sits under the baseline of its row. */
  x: number
  width: number
  /** The sphere: centre and diameter in CSS pixels. Spheres sit on the row's baseline. */
  cx: number
  cy: number
  diameter: number
  /** Top of the label, under the row's baseline. */
  labelY: number
}
export type LayoutOutside = { id: string; reason: 'subpixel' | 'no-radius'; diameter: number }
export type Layout = {
  /** CSS pixels per kilometre: the one linear scale of every sphere. 0 when no body has a radius. */
  pxPerKm: number
  /** The largest body's diameter, in CSS pixels. */
  largestDiameter: number
  largestId: string | null
  width: number
  height: number
  rows: number
  cells: LayoutCell[]
  outside: LayoutOutside[]
}

/**
 * One linear scale for every body (diameter = 2 R × pxPerKm), rows from left to right in the order given, centred,
 * bodies bottom-aligned on a baseline per row. The largest body is as big as `maxDiameter` unless shrinking it (not below
 * `minDiameter`) needs fewer rows; then it is the largest size that needs the fewest. Rows wrap at the same scale.
 * A body under `MIN_DRAWN_DIAMETER` is left out of the figure (`outside`), as is a body without a radius.
 */
export function layoutSpheres(items: readonly LayoutItem[], options: LayoutOptions): Layout {
  const width = Math.max(0, Number.isFinite(options.width) ? options.width : 0)
  const gap = options.gap ?? 16
  const cellMin = options.cellMin ?? 92
  const labelHeight = options.labelHeight ?? 112
  const maxDiameter = Math.min(options.maxDiameter ?? 176, Math.max(width, 1))
  const minDiameter = Math.min(options.minDiameter ?? 96, maxDiameter)
  const radii = items.filter(item => item.radiusKm !== null && item.radiusKm > 0 && Number.isFinite(item.radiusKm))
  const largest = radii.reduce<LayoutItem | null>((best, item) => !best || item.radiusKm! > best.radiusKm! ? item : best, null)
  const empty: Layout = { pxPerKm: 0, largestDiameter: 0, largestId: null, width, height: 0, rows: 0, cells: [], outside: [] }
  if (!largest) {
    return { ...empty, outside: items.map(item => ({ id: item.id, reason: 'no-radius' as const, diameter: 0 })) }
  }
  const largestKm = largest.radiusKm!

  const plan = (largestDiameter: number) => {
    const pxPerKm = largestDiameter / (2 * largestKm)
    const drawn: { id: string; diameter: number; cell: number }[] = []
    const outside: LayoutOutside[] = []
    for (const item of items) {
      if (!radii.includes(item)) { outside.push({ id: item.id, reason: 'no-radius', diameter: 0 }); continue }
      const diameter = 2 * item.radiusKm! * pxPerKm
      if (diameter < MIN_DRAWN_DIAMETER) outside.push({ id: item.id, reason: 'subpixel', diameter })
      else drawn.push({ id: item.id, diameter, cell: Math.max(diameter, cellMin) })
    }
    return { pxPerKm, drawn, outside }
  }
  const rowWidth = (cells: { cell: number }[]) => cells.reduce((sum, cell) => sum + cell.cell, 0) + gap * Math.max(0, cells.length - 1)

  const wrap = (drawn: { id: string; diameter: number; cell: number }[]) => {
    const out: (typeof drawn)[] = []
    let line: typeof drawn = []
    for (const cell of drawn) {
      if (line.length && rowWidth([...line, cell]) > width) { out.push(line); line = [] }
      line.push(cell)
    }
    if (line.length) out.push(line)
    return out
  }
  // The fewest rows the allowed range of sizes can give, at the largest size that gives them. A size that would push a
  // body under one pixel (so that it drops out of the figure) is never chosen just to save a row.
  const wanted = plan(maxDiameter).drawn.length
  const sizes: { diameter: number; rows: number }[] = []
  for (let candidate = maxDiameter; candidate >= minDiameter; candidate -= 4) {
    const { drawn } = plan(candidate)
    if (drawn.length >= wanted) sizes.push({ diameter: candidate, rows: wrap(drawn).length })
  }
  const fewest = Math.min(...sizes.map(size => size.rows))
  const diameter = sizes.find(size => size.rows === fewest)?.diameter ?? maxDiameter
  const { pxPerKm, drawn, outside } = plan(diameter)
  const rows = wrap(drawn)

  const cells: LayoutCell[] = []
  let top = 0
  rows.forEach((row, index) => {
    const height = Math.max(...row.map(cell => cell.diameter))
    let x = Math.max(0, (width - rowWidth(row)) / 2)
    for (const cell of row) {
      cells.push({
        id: cell.id, row: index, x, width: cell.cell, cx: x + cell.cell / 2, cy: top + height - cell.diameter / 2,
        diameter: cell.diameter, labelY: top + height + 6,
      })
      x += cell.cell + gap
    }
    top += height + labelHeight
  })
  return { pxPerKm, largestDiameter: 2 * largestKm * pxPerKm, largestId: largest.id, width, height: top, rows: rows.length, cells, outside }
}

/** A round length (1, 2 or 5 × 10ⁿ km) whose bar is between `minPx` and `maxPx` wide at this scale; null when none is. */
export function scaleBarKm(pxPerKm: number, minPx = 48, maxPx = 140): number | null {
  if (!(pxPerKm > 0)) return null
  for (let exponent = -3; exponent <= 7; exponent++) {
    for (const mantissa of [1, 2, 5]) {
      const km = mantissa * 10 ** exponent
      const px = km * pxPerKm
      if (px >= minPx && px <= maxPx) return km
    }
  }
  return null
}

// ---------------------------------------------------------------- what each body is shown as

export type SphereMode = 'sphere' | 'loading' | 'no-surface' | 'unsupported' | 'error'

/** What one drawn body looks like: the measured sphere once a level is on it, else a diameter outline and why. */
export function sphereMode(body: Pick<SphereBody, 'type'>, state: Pick<ObservedState, 'status' | 'image'> | undefined, ready: boolean): SphereMode {
  if (!sphereCanCarry(body)) return 'unsupported'
  if (state?.image && state.image.width > 0 && ready) return 'sphere'
  if (state?.status === 'unavailable') return 'no-surface'
  if (state?.status === 'error') return 'error'
  return 'loading'
}

// ---------------------------------------------------------------- the disc

/** The flat colour of "no data": where the source left pixels transparent, a plain neutral grey, never terrain. */
export const NO_DATA_COLOUR = '#5d646c'
/** One illustrative light for every body, in view axes (x right, y up, z toward the viewer). It is not the Sun's phase. */
export const UNIFORM_LIGHT: readonly [number, number, number] = [-0.28, 0.3, 0.91]

/** The sub-observer longitude (degrees east, any range) as a disc's `angle` in radians: the point at this longitude faces the viewer. */
export const centralAngle = (longitudeDegrees: number) => ((longitudeDegrees % 360) + 360) % 360 * Math.PI / 180
/** The sub-observer latitude (degrees, positive shows the north pole) as a disc's `pitch` in radians, limited to ±90°. */
export const centralPitch = (latitudeDegrees: number) => Math.max(-90, Math.min(90, latitudeDegrees)) * Math.PI / 180

/** A stable 32-bit seed from an id (the disc's procedural seed; unused once an opaque image covers the body). */
export function sphereSeed(id: string) {
  let hash = 2166136261
  for (let index = 0; index < id.length; index++) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619)
  return hash >>> 0
}

// ---------------------------------------------------------------- text

export function formatKm(km: number, zh: boolean) {
  const digits = km >= 100 ? 0 : km >= 10 ? 1 : 2
  return `${km.toLocaleString(zh ? 'zh-CN' : 'en-US', { maximumFractionDigits: digits })} km`
}
export function formatPixels(pixels: number, zh: boolean) {
  const digits = pixels >= 10 ? 0 : pixels >= 1 ? 1 : pixels >= 0.01 ? 2 : 3
  return `${pixels.toLocaleString(zh ? 'zh-CN' : 'en-US', { maximumFractionDigits: digits })} px`
}
