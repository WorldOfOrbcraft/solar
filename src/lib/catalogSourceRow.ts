import type { CatalogLocator } from '../types'
import { countSetBits } from '@dajiaohuang/orbcraft/terrain/grid'
import type { CatalogSourceSelection } from './catalogStreaming'

// Set bits per byte value, for scans that step one mask byte at a time.
const BYTE_BITS = Uint8Array.from({ length: 256 }, (_, value) => countSetBits(Uint8Array.of(value)))

export const CATALOG_SOURCE_RANK_BLOCK_BYTES = 256

/** Inverse upload-order lookup for an explicitly picked point. Metadata is
 * hydrated only for this locator, never for the complete rendered cloud. */
export function catalogSourceLocator(selection: CatalogSourceSelection, ordinal: number): CatalogLocator | null {
  if (!Number.isSafeInteger(ordinal) || ordinal < 0) return null
  let remaining = ordinal
  for (const shard of selection.shards) {
    for (let byte = 0; byte < shard.selectedRows.length; byte++) {
      const value = shard.selectedRows[byte], count = BYTE_BITS[value]
      if (remaining >= count) { remaining -= count; continue }
      for (let bit = 0; bit < 8; bit++) {
        if (value & (1 << bit)) {
          if (remaining-- === 0) return { chunkIndex: shard.chunk, rowIndex: byte * 8 + bit }
        }
      }
    }
  }
  return null
}

/** Build once for checked, immutable upload masks; never mutate those masks
 * during this lookup's lifetime. Offsets follow upload order, not chunk number. */
export function createCatalogSourceRowLookup(selection: CatalogSourceSelection) {
  if (selection.shards.length > 65_536) throw new RangeError('Too many catalog source shards')
  const shards = new Map<number, { mask: Uint8Array; prefix: Uint32Array; offset: number }>()
  let offset = 0
  for (const shard of selection.shards) {
    const mask = shard.selectedRows
    if (!Number.isSafeInteger(shard.chunk) || shard.chunk < 0 || shard.chunk >= 65_536 ||
        shards.has(shard.chunk) || !(mask instanceof Uint8Array) || mask.length > 8192) {
      throw new RangeError('Invalid catalog source rank shard')
    }
    const prefix = new Uint32Array(Math.ceil(mask.length / CATALOG_SOURCE_RANK_BLOCK_BYTES))
    let count = 0
    for (let block = 0; block < prefix.length; block++) {
      prefix[block] = count
      count += countSetBits(mask.subarray(block * CATALOG_SOURCE_RANK_BLOCK_BYTES, (block + 1) * CATALOG_SOURCE_RANK_BLOCK_BYTES))
    }
    shards.set(shard.chunk, { mask, prefix, offset })
    offset += count
  }
  const row = (locator: CatalogLocator): number | undefined => {
    if (!Number.isSafeInteger(locator.chunkIndex) || locator.chunkIndex < 0 ||
        !Number.isSafeInteger(locator.rowIndex) || locator.rowIndex < 0) return undefined
    const shard = shards.get(locator.chunkIndex)
    if (!shard) return undefined
    const byte = Math.floor(locator.rowIndex / 8), bit = locator.rowIndex & 7
    if (byte >= shard.mask.length || !(shard.mask[byte] & (1 << bit))) return undefined
    const block = Math.floor(byte / CATALOG_SOURCE_RANK_BLOCK_BYTES)
    // Rows before this one inside its block (LSB-first, like the upload masks).
    const blockStart = block * CATALOG_SOURCE_RANK_BLOCK_BYTES
    return shard.offset + shard.prefix[block] + countSetBits(shard.mask.subarray(blockStart), locator.rowIndex - blockStart * 8)
  }
  return {
    count: offset,
    row,
    rows(locators: readonly CatalogLocator[]): (number | undefined)[] {
      if (locators.length > 256) throw new RangeError('Catalog selection mapping accepts at most 256 locators')
      return locators.map(row)
    },
  }
}

/** Resolve a source locator only through the checked upload-order masks. */
export function catalogUploadedRow(selection: CatalogSourceSelection, locator: CatalogLocator): number | undefined {
  if (!Number.isSafeInteger(locator.chunkIndex) || locator.chunkIndex < 0 || !Number.isSafeInteger(locator.rowIndex) || locator.rowIndex < 0) return undefined
  let start = 0
  for (const shard of selection.shards) {
    if (shard.chunk === locator.chunkIndex) {
      const byte = Math.floor(locator.rowIndex/8), bit = locator.rowIndex&7
      if (byte >= shard.selectedRows.length || !(shard.selectedRows[byte] & (1 << bit))) return undefined
      return start + countSetBits(shard.selectedRows, locator.rowIndex)
    }
    start += countSetBits(shard.selectedRows)
  }
  return undefined
}

/** Resolve a bounded group with one bitmap scan, preserving caller order. */
export function catalogUploadedRows(selection: CatalogSourceSelection, locators: readonly CatalogLocator[]): (number | undefined)[] {
  if (locators.length > 256) throw new RangeError('Catalog selection mapping accepts at most 256 locators')
  const output: (number | undefined)[] = new Array(locators.length).fill(undefined)
  const groups = new Map<number, { row: number; index: number }[]>()
  locators.forEach((locator, index) => {
    if (!Number.isSafeInteger(locator.chunkIndex) || locator.chunkIndex < 0 || !Number.isSafeInteger(locator.rowIndex) || locator.rowIndex < 0) return
    const group = groups.get(locator.chunkIndex) ?? []
    group.push({ row: locator.rowIndex, index }); groups.set(locator.chunkIndex, group)
  })
  let offset = 0
  for (const shard of selection.shards) {
    const group = groups.get(shard.chunk)?.sort((a, b) => a.row-b.row) ?? []
    let cursor = 0
    for (let byte = 0; byte < shard.selectedRows.length; byte++) {
      const value = shard.selectedRows[byte]
      while (cursor < group.length && Math.floor(group[cursor].row/8) === byte) {
        const target = group[cursor++], bit = target.row&7
        if (value & (1 << bit)) output[target.index] = offset+BYTE_BITS[value & ((1 << bit)-1)]
      }
      offset += BYTE_BITS[value]
    }
  }
  return output
}
