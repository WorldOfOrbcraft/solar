// Checks of the shaded relief of a measured elevation layer (src/lib/reliefLayer.ts).
// Run: node --experimental-strip-types --test tests/relief-layer.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reliefLayer, reliefRange, reliefPalette, RELIEF_NO_DATA } from '../src/lib/reliefLayer.ts'

const R = 1737400
function layer(width: number, height: number, value: (column: number, row: number) => number) {
  const samples = new Int16Array(width * height)
  for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) samples[row * width + column] = value(column, row)
  return { level: { width, height }, samples }
}

test('the colour range is the 2nd to 98th percentile of the valued samples; gaps are not counted', () => {
  const samples = new Int16Array(1000)
  for (let i = 0; i < 1000; i++) samples[i] = i < 10 ? RELIEF_NO_DATA : i - 10 // 0 … 989
  const range = reliefRange(samples)!
  assert.equal(range.valid, 990)
  assert.equal(range.lowM, 19) // ceil(0.02 × 990) = 20th value
  assert.equal(range.highM, 970) // ceil(0.98 × 990) = 971st value
  assert.equal(reliefRange(new Int16Array([RELIEF_NO_DATA, RELIEF_NO_DATA])), null)
  const flat = reliefRange(new Int16Array([5, 5, 5]))!
  assert.ok(flat.highM > flat.lowM)
})

test('the palette spans the range in five stops', () => {
  const palette = reliefPalette(-1000, 3000)
  assert.equal(palette.length, 5)
  assert.equal(palette[0][0], -1000)
  assert.equal(palette[4][0], 3000)
})

test('gaps are transparent, values opaque, and the input is not modified', () => {
  const input = layer(36, 18, (c, r) => c === 4 && r === 9 ? RELIEF_NO_DATA : 100 * c + r)
  const before = input.samples.slice()
  const relief = reliefLayer(input, R)!
  assert.deepEqual(input.samples, before)
  assert.equal(relief.data.length, 36 * 18 * 4)
  assert.equal(relief.gaps, 1)
  assert.equal(relief.data[(9 * 36 + 4) * 4 + 3], 0)
  assert.equal(relief.data[(9 * 36 + 5) * 4 + 3], 255)
})

test('a flat layer is evenly lit; a slope facing the north-west light is brighter than one facing away', () => {
  const flat = reliefLayer(layer(36, 18, () => 0), R)!
  const pixel = (l: typeof flat, c: number, r: number) => l.data[(r * l.width + c) * 4]
  assert.equal(pixel(flat, 3, 9), pixel(flat, 20, 9))
  // A ridge running north-south at column 18: its west flank faces the light, its east flank does not.
  const ridge = layer(72, 36, (c) => 4000 - 400 * Math.abs(c - 18))
  const relief = reliefLayer(ridge, R, 10)!
  assert.ok(pixel(relief, 15, 18) > pixel(relief, 21, 18), `${pixel(relief, 15, 18)} vs ${pixel(relief, 21, 18)}`)
})

test('the seam: columns at 180° W and 180° E are neighbours', () => {
  // A ramp that rises eastwards everywhere except across the seam: wrap makes the first column see the last.
  const wrapped = reliefLayer(layer(36, 18, c => c === 0 ? 0 : 5000), R, 10)!
  const pixel = (c: number) => wrapped.data[(9 * 36 + c) * 4]
  assert.notEqual(pixel(35), pixel(18))
})

test('bad inputs return null rather than a guess', () => {
  assert.equal(reliefLayer({ level: { width: 1, height: 1 }, samples: new Int16Array(1) }, R), null)
  assert.equal(reliefLayer({ level: { width: 4, height: 2 }, samples: new Int16Array(7) }, R), null)
  assert.equal(reliefLayer(layer(4, 2, () => 0), 0), null)
  assert.equal(reliefLayer(layer(4, 2, () => RELIEF_NO_DATA), R), null)
})
