/** Bounded deterministic sampling prevents a distant outlier from flattening
 * the initial scene. It changes framing only, never point admission. */
export function catalogFramingRadius(positions: Float64Array, dimensions: 2 | 3, count: number, origin: { x: number; y: number; z?: number }) {
  const available = Math.min(count, Math.floor(positions.length / dimensions))
  const samples = Math.min(2048, available), radii: number[] = []
  for (let sample = 0; sample < samples; sample++) {
    const offset = Math.floor(sample * available / samples) * dimensions
    const radius = Math.hypot(positions[offset] - origin.x, positions[offset + 1] - origin.y,
      dimensions === 3 ? positions[offset + 2] - (origin.z ?? 0) : 0)
    if (Number.isFinite(radius)) radii.push(radius)
  }
  radii.sort((a, b) => a - b)
  return radii.length ? radii[Math.floor((radii.length - 1) * .95)] * 1.08 : 0
}
