// Pure policy for the observed (measured) global surface layers of the real 3D bodies.
// Nothing here touches the DOM, Three or the network: it chooses how much of a global
// colour image and elevation grid a body on screen needs and how much the device may take.
// The measured pack is `public/packs/solar/surfaces` (orbcraft `solar/surface`): 2:1
// equirectangular, east-positive longitude, north-up, elevation in metres, -32768 = no data.
import type { RenderQuality } from '../types'

export const OBSERVED_NO_DATA = -32768
const MIB = 1024 * 1024

/** What a pixel row of the equirectangular image at this width costs on the GPU (RGBA8 with mipmaps). */
export function observedTextureBytes(width: number) {
  return Math.ceil(width * (width / 2) * 4 * 4 / 3)
}

/** What one elevation level costs while it is shown: decoded Int16 samples, the Float32 grid and its RG32F texture. */
export function observedTerrainBytes(width: number) {
  const height = width / 2
  return width * height * 2 + (width + 1) * (height + 1) * 4 * 3
}

const IMAGE_WIDTH_CEILING: Record<RenderQuality, number> = { auto: 2048, balanced: 4096, max: 16384 }
const ELEVATION_WIDTH_CEILING: Record<RenderQuality, number> = { auto: 1024, balanced: 1024, max: 4096 }
const TEXTURE_BYTES: Record<RenderQuality, number> = { auto: 24 * MIB, balanced: 64 * MIB, max: 192 * MIB }
const TERRAIN_BYTES: Record<RenderQuality, number> = { auto: 16 * MIB, balanced: 32 * MIB, max: 160 * MIB }
// Download caches of the shared reader (decoded bodies, one entry per level).
const IMAGE_CACHE: Record<RenderQuality, number> = { auto: 96 * MIB, balanced: 176 * MIB, max: 288 * MIB }
const TERRAIN_CACHE: Record<RenderQuality, number> = { auto: 16 * MIB, balanced: 32 * MIB, max: 96 * MIB }
const TIERS: readonly RenderQuality[] = ['auto', 'balanced', 'max']

export type ObservedLimitReason = 'quality' | 'device-memory' | 'texture-size'
export type ObservedDevice = {
  /** `renderer.capabilities.maxTextureSize`. A hard limit. */
  maxTextureSize: number
  /** `navigator.deviceMemory` in GiB when the browser reports it. It may only lower the budget. */
  deviceMemoryGiB?: number
}
export type ObservedBudget = {
  tier: RenderQuality
  imageWidth: number
  elevationWidth: number
  imageCacheBytes: number
  terrainCacheBytes: number
  /** What bound the image width: the quality tier, a low-memory device or the device's largest texture. */
  imageLimit: ObservedLimitReason
}

function widthWithin(ceiling: number, bytes: number, cost: (width: number) => number) {
  let width = 512
  while (width * 2 <= ceiling && cost(width * 2) <= bytes) width *= 2
  return width
}

/** Hard upper bounds on level widths for a quality setting and device. Frame timing stays authoritative;
 * a small device only lowers the tier, never raises it. */
export function observedBudget(quality: RenderQuality, device: ObservedDevice): ObservedBudget {
  const memoryTier: RenderQuality = device.deviceMemoryGiB === undefined ? 'max'
    : device.deviceMemoryGiB <= 2 ? 'auto' : device.deviceMemoryGiB <= 4 ? 'balanced' : 'max'
  const tier = TIERS[Math.min(TIERS.indexOf(quality), TIERS.indexOf(memoryTier))]
  const texture = Number.isFinite(device.maxTextureSize) && device.maxTextureSize >= 512 ? Math.floor(device.maxTextureSize) : 2048
  const byQuality = Math.min(IMAGE_WIDTH_CEILING[tier], widthWithin(16384, TEXTURE_BYTES[tier], observedTextureBytes))
  const imageWidth = Math.min(byQuality, texture)
  const imageLimit: ObservedLimitReason = texture < byQuality ? 'texture-size' : tier !== quality ? 'device-memory' : 'quality'
  const elevationWidth = Math.min(ELEVATION_WIDTH_CEILING[tier], widthWithin(8192, TERRAIN_BYTES[tier], observedTerrainBytes), texture - 1)
  return { tier, imageWidth, elevationWidth, imageCacheBytes: IMAGE_CACHE[tier], terrainCacheBytes: TERRAIN_CACHE[tier], imageLimit }
}

/** Apparent diameter in CSS pixels of a sphere of `radius` seen from `distance` with a vertical field of view in degrees. */
export function apparentDiameterPixels(radius: number, distance: number, fovDegrees: number, viewportHeight: number) {
  if (!(radius > 0) || !(viewportHeight > 0) || !(fovDegrees > 0 && fovDegrees < 180) || !Number.isFinite(distance)) return 0
  if (distance <= radius) return 1e6
  const focal = viewportHeight / (2 * Math.tan(fovDegrees * Math.PI / 360))
  return Math.min(1e6, 2 * focal * radius / Math.sqrt(distance * distance - radius * radius))
}

/** Image width that gives about one texel per device pixel at the centre of the visible disc:
 * the disc's diameter spans half a revolution of longitude, so a texture of width W has W / pi texels per radius. */
export function wantedImageWidth(apparentPixels: number, pixelRatio: number) {
  if (!(apparentPixels > 0) || !(pixelRatio > 0)) return 0
  return Math.ceil(Math.PI * apparentPixels * pixelRatio)
}

/** The one-step-at-a-time schedule. Levels already in use stay, the next larger level inside `limit`
 * is chosen, and nothing is returned once the first level that reaches `wanted` (or the largest allowed) is shown. */
export function nextObservedWidth(widths: readonly number[], current: number, wanted: number, limit: number): number | undefined {
  const usable = widths.filter(width => width <= limit).sort((a, b) => a - b)
  if (!usable.length) return undefined
  const goal = usable.find(width => width >= wanted) ?? usable[usable.length - 1]
  return current >= goal ? undefined : usable.find(width => width > current)
}

/** The width the schedule is heading for (see nextObservedWidth), or 0 when no level fits `limit`. */
export function goalObservedWidth(widths: readonly number[], wanted: number, limit: number) {
  const usable = widths.filter(width => width <= limit).sort((a, b) => a - b)
  return usable.find(width => width >= wanted) ?? usable[usable.length - 1] ?? 0
}

/** One pixel-is-area elevation sample (metres above the layer's own datum) at east-positive longitude and latitude,
 * read from the original samples, not the seam-inclusive display grid. `null` marks a gap or an invalid point. */
export function probeObservedElevation(level: { width: number; height: number }, samples: Int16Array, longitude: number, latitude: number): number | null {
  const { width, height } = level
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || Math.abs(latitude) > 90 || samples.length !== width * height) return null
  const wrapped = ((longitude + 180) % 360 + 360) % 360
  const column = Math.min(width - 1, Math.floor(wrapped / 360 * width))
  const row = Math.min(height - 1, Math.max(0, Math.floor((90 - latitude) / 180 * height)))
  const value = samples[row * width + column]
  return value === OBSERVED_NO_DATA ? null : value
}

/** Fraction of an elevation level that is no data (0 to 1). */
export function observedGapFraction(samples: Int16Array) {
  if (!samples.length) return 0
  let gaps = 0
  for (let index = 0; index < samples.length; index++) if (samples[index] === OBSERVED_NO_DATA) gaps++
  return gaps / samples.length
}

/** Fraction of fully transparent pixels (source pixels with no data) of an RGBA buffer. */
export function transparentFraction(rgba: ArrayLike<number>) {
  const pixels = Math.floor(rgba.length / 4)
  if (!pixels) return 0
  let clear = 0
  for (let index = 3; index < pixels * 4; index += 4) if (rgba[index] === 0) clear++
  return clear / pixels
}

/** Plain facts the pack's own description states about its product. The words are matched, not interpreted;
 * the description itself is always shown beside them. */
export type ObservedProductNote = 'radar' | 'near-infrared' | 'monochrome' | 'enhanced-colour' | 'approximate-natural-colour' | 'snapshot'
export function observedProductNotes(full: string): ObservedProductNote[] {
  // The pack appends its own processing record and a generic true-colour disclaimer; only the source's product counts.
  const description = full.split(/Orbcraft published levels|Not a true-colour photograph unless/)[0]
  const notes: ObservedProductNote[] = []
  if (/\bradar\b/i.test(description)) notes.push('radar')
  if (/near-infrared/i.test(description) && !/^\s*enhanced/i.test(description)) notes.push('near-infrared')
  if (/\b(monochrome|grayscale|greyscale|panchromatic)\b/i.test(description.slice(0, 400)) && !/^\s*enhanced/i.test(description)) notes.push('monochrome')
  if (/\benhanced\b|false\)? colou?r|\bnot natural colou?r|stretched/i.test(description)) notes.push('enhanced-colour')
  if (/natural-colour|natural-looking/i.test(description.slice(0, 160))) notes.push('approximate-natural-colour')
  if (/\bsnapshot of one rotation\b/i.test(description)) notes.push('snapshot')
  return notes
}

/** The description's opening sentence, for a one-line product type. */
export function observedFirstSentence(description: string, limit = 220) {
  const text = description.replace(/\s+/g, ' ').trim()
  const end = text.search(/\.\s+[A-Z]/)
  const sentence = end > 20 ? text.slice(0, end + 1) : text
  return sentence.length > limit ? `${sentence.slice(0, limit - 1).trimEnd()}…` : sentence
}

/** The observing window a description states for a one-rotation snapshot (the OPAL maps of the giant planets), as printed:
 * `{ rotation: '2025a', window: '2025-12-11 07:24 to 15:22 UT' }`. Null when the description states none. */
export function observedSnapshot(description: string): { rotation?: string; window: string } | null {
  const text = description.replace(/\s+/g, ' ')
  const window = /\bobserved (\d{4}-\d{2}-\d{2}[^()]*?UT)/.exec(text)?.[1]?.trim()
  if (!window) return null
  const rotation = /\bRotation (\w+), observed\b/.exec(text)?.[1]
  return rotation ? { rotation, window } : { window }
}

/** What a colour layer's own description says about gaps, as printed. The words are matched, never measured:
 * a black pixel is not a gap unless the source says so (no threshold is applied to the image anywhere).
 * - `mask: 'alpha'`: the levels carry per-pixel alpha and alpha 0 is no data (Mercury, Venus, the OPAL giant planets, most moons).
 * - `mask: 'none'`: no per-pixel mask; a transparency count of 0 then says nothing about gaps (Mars and earlier Mercury and Venus products).
 * `stated` is the source's own statement of gaps left black, with its share when it gives one ("7.3 % of pixels",
 * "about 4 % of the globe", "Source gaps (if any) left black"). */
export type ObservedGapNote = {
  mask: 'alpha' | 'none'
  stated?: { percent?: number; approximate?: boolean; where?: string; conditional?: boolean }
}

const ALPHA_MASK = /\bMissing data is kept as transparency\b|\balpha 0 means\b|\b(?:are|is) transparent \(alpha 0\)/i
const NO_MASK = /\bno per-pixel mask\b|\bhave no transparency\b|\bno alpha channel\b/i
// "is left black", "left black", "kept black", "stored as black", "black, not filled" ...
const LEFT_BLACK = /\b(?:left|kept|stored|drawn|rendered|shown|stays?|remain(?:s|ed)?)\s+(?:as\s+)?(?:solid\s+)?black\b|\bblack,?\s+not\s+filled\b|\bare\s+black\b/i
const GAP_WORD = /\b(?:no[- ]data|nodata|gaps?|unmapped|unobserved|missing|uncovered)\b/i

/** Text up to the parenthesis that closes the one this was read inside, at a `;`, or the end; nested pairs stay. */
function readInside(text: string) {
  let depth = 0
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '(') depth++
    else if (char === ')') { if (depth === 0) return text.slice(0, index); depth-- }
    else if (char === ';' && depth === 0) return text.slice(0, index)
  }
  return text
}

function statedFromSentence(sentence: string): NonNullable<ObservedGapNote['stated']> {
  const stated: NonNullable<ObservedGapNote['stated']> = {}
  if (/\(if any\)|\bif any\b/i.test(sentence)) stated.conditional = true
  const share = /(\d+(?:\.\d+)?)\s*%/.exec(sentence)
  if (!share) return stated
  const percent = Number(share[1])
  if (!Number.isFinite(percent)) return stated
  stated.percent = percent
  if (/(?:about|approximately|roughly|around|~|≈)\s*$/i.test(sentence.slice(Math.max(0, share.index - 16), share.index))) stated.approximate = true
  const rest = sentence.slice(share.index + share[0].length).replace(/^\s*of\s+(?:the\s+)?(?:globe|surface|map|image|body|pixels|planet)\b/i, '')
  let where: string | undefined
  if (/^\s*:/.test(rest)) where = readInside(rest.replace(/^\s*:\s*/, ''))
  else if (/^\s*\(/.test(rest)) where = readInside(rest.replace(/^\s*\(\s*/, ''))
  where = where?.replace(/\s+/g, ' ').trim()
  if (where) stated.where = where
  return stated
}

export function observedGapNote(description: string): ObservedGapNote {
  const text = description.replace(/\s+/g, ' ')
  const mask: ObservedGapNote['mask'] = ALPHA_MASK.test(text) && !NO_MASK.test(text) ? 'alpha' : 'none'
  // A statement is one sentence (a period before a capital or a bracket) that names gaps and says they stay black.
  for (const sentence of text.split(/\.(?=\s+[A-Z(])/)) {
    if (LEFT_BLACK.test(sentence) && GAP_WORD.test(sentence)) return { mask, stated: statedFromSentence(sentence) }
  }
  return { mask }
}

/** The share of unobserved pixels the description states for black-kept gaps, as printed (OPAL giants: "7.3 % of pixels
 * (the polar caps …)"; Mercury: "about 4 % of the globe"). Null when it states no share. */
export function observedStatedGaps(description: string): { percent: number; where?: string; approximate?: boolean } | null {
  const stated = observedGapNote(description).stated
  if (!stated || stated.percent === undefined) return null
  return { percent: stated.percent, ...(stated.where ? { where: stated.where } : {}), ...(stated.approximate ? { approximate: true } : {}) }
}

/** The NAIF ID a Solar frame id spells out (`naif:601`), for bodies whose id is not the pack's name. */
export function naifFromBodyId(id: string): number | undefined {
  const match = /^naif:(-?\d+)$/.exec(id)
  if (match) return Number(match[1])
  // The measured pack and Solar's body registry use the short numbered-asteroid convention.
  const asteroid = /^asteroid:([1-9]\d{0,5})$/.exec(id)
  return asteroid ? 2_000_000 + Number(asteroid[1]) : undefined
}
