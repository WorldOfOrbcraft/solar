import capacity from '../data/gaiaCapacity.json'
import { ByteCache } from '@dajiaohuang/orbcraft/data/cache'
import { isSha256Hex } from '@dajiaohuang/orbcraft/data/verified'

function ownedBytes(bytes: Uint8Array): Uint8Array {
  const backing = bytes.buffer
  return bytes.byteOffset === 0 && backing instanceof ArrayBuffer && backing.byteLength === bytes.byteLength
    ? bytes : Uint8Array.from(bytes)
}

/** Session-only encoded source bytes. LRU limits exclude active decode/GPU memory. */
export class GaiaSourceCache {
  private readonly entries: ByteCache<Uint8Array, string>
  readonly maxBytes: number
  readonly maxEntries: number
  constructor(maxBytes = capacity.defaultCacheBytes, maxEntries = 128) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > capacity.maxCacheBytes || !Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > 2592) throw new Error('Invalid Gaia cache budget')
    this.maxBytes = maxBytes; this.maxEntries = maxEntries
    // Adopt a standalone buffer; copy a view into a larger or shared backing store.
    this.entries = new ByteCache<Uint8Array, string>(maxBytes, bytes => bytes.byteLength, { maxEntries, admit: ownedBytes })
  }
  get retainedBytes() { return this.entries.diagnostics.bytes }
  get count() { return this.entries.diagnostics.entries }
  get(hash: string, expectedBytes?: number): Uint8Array | undefined {
    return this.borrowForRead(hash, expectedBytes)?.slice()
  }
  /** Borrow cache-owned bytes for read-only verification; never mutate or transfer them. */
  borrowForRead(hash: string, expectedBytes?: number): Uint8Array | undefined {
    if (expectedBytes !== undefined && (!Number.isSafeInteger(expectedBytes) || expectedBytes < 1)) throw new Error('Invalid Gaia cache expected byte length')
    const bytes = this.entries.peek(hash)
    if (!bytes) return
    // Reject mismatched entries before exposing the cache-owned array.
    if (expectedBytes !== undefined && bytes.byteLength !== expectedBytes) {
      this.entries.delete(hash)
      return
    }
    return this.entries.peek(hash, { touch: true })
  }
  put(hash: string, bytes: Uint8Array) {
    if (!isSha256Hex(hash)) throw new Error('Invalid Gaia cache hash')
    if (bytes.byteLength > this.maxBytes) return
    // The caller keeps its array: always store a copy.
    this.entries.set(hash, Uint8Array.from(bytes))
  }
  /** Adopt a standalone owned buffer after validation; callers must not mutate it afterward. */
  putOwned(hash: string, bytes: Uint8Array) {
    if (!isSha256Hex(hash)) throw new Error('Invalid Gaia cache hash')
    if (bytes.byteLength > this.maxBytes) return
    this.entries.set(hash, bytes)
  }
  delete(hash: string) {
    this.entries.delete(hash)
  }
  clear() { this.entries.clear() }
}
