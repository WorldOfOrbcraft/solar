// Run: node --experimental-strip-types --test tests/element-epoch-age.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { elementEpochAge } from '../src/lib/elementEpochAge.ts'

test('distance in time from the epoch, signed, in days, years and revolutions', () => {
  const after = elementEpochAge({ epochJd: 2460000.5 }, 2460000.5 + 3652.5, 1826.25)!
  assert.equal(after.direction, 'after')
  assert.equal(after.offsetDays, 3652.5)
  assert.equal(after.offsetYears, 10)
  assert.equal(after.revolutions, 2)
  const before = elementEpochAge({ epochJd: 2460000.5 }, 2460000.5 - 365.25, 365.25)!
  assert.equal(before.direction, 'before')
  assert.equal(before.offsetYears, -1)
  assert.equal(before.revolutions, -1)
})

test('at the epoch, with no period, and with bad numbers', () => {
  assert.equal(elementEpochAge({ epochJd: 2460000.5 }, 2460000.6, 100)!.direction, 'at')
  assert.equal(elementEpochAge({ epochJd: 2460000.5 }, 2460100.5, null)!.revolutions, null)
  assert.equal(elementEpochAge({ epochJd: 2460000.5 }, 2460100.5, -3)!.revolutions, null)
  assert.equal(elementEpochAge({ epochJd: Number.NaN }, 2460100.5, 100), null)
  assert.equal(elementEpochAge({ epochJd: 2460000.5 }, Number.POSITIVE_INFINITY, 100), null)
})
