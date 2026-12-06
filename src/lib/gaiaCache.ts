import capacity from '../data/gaiaCapacity.json'
import { ByteCache } from '@dajiaohuang/orbcraft/data/cache'
import { isSha256Hex } from '@dajiaohuang/orbcraft/data/verified'

/** Session-only encoded source bytes. LRU limits exclude active decode/GPU memory. */
export class GaiaSourceCache {
  private readonly entries: ByteCache<Uint8Array>
  readonly maxBytes: number
  readonly maxEntries: number
  constructor(maxBytes = capacity.defaultCacheBytes, maxEntries = 128) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > capacity.maxCacheBytes || !Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > 2592) throw new Error('Invalid Gaia cache budget')
    this.maxBytes = maxBytes; this.maxEntries = maxEntries
    this.entries = new ByteCache<Uint8Array>(maxBytes, bytes => bytes.byteLength, { maxEntries })
  }
  private static key(hash: string) { return { resource: 'gaia-source', version: '', part: hash } }
  get retainedBytes() { return this.entries.diagnostics.bytes }
  get count() { return this.entries.diagnostics.entries }
  get(hash: string, expectedBytes?: number): Uint8Array | undefined {
    return this.borrowForRead(hash, expectedBytes)?.slice()
  }
  /** Borrow cache-owned bytes for read-only verification; never mutate or transfer them. */
  borrowForRead(hash: string, expectedBytes?: number): Uint8Array | undefined {
    if (expectedBytes !== undefined && (!Number.isSafeInteger(expectedBytes) || expectedBytes < 1)) throw new Error('Invalid Gaia cache expected byte length')
    const key = GaiaSourceCache.key(hash)
    const bytes = this.entries.peek(key)
    if (!bytes) return
    // Reject mismatched entries before exposing the cache-owned array.
    if (expectedBytes !== undefined && bytes.byteLength !== expectedBytes) {
      this.entries.delete(key)
      return
    }
    return this.entries.peek(key, { touch: true })
  }
  put(hash: string, bytes: Uint8Array) {
    if (!isSha256Hex(hash)) throw new Error('Invalid Gaia cache hash')
    if (bytes.byteLength > this.maxBytes) return
    this.entries.set(GaiaSourceCache.key(hash), Uint8Array.from(bytes))
  }
  /** Adopt a standalone owned buffer after validation; callers must not mutate it afterward. */
  putOwned(hash: string, bytes: Uint8Array) {
    if (!isSha256Hex(hash)) throw new Error('Invalid Gaia cache hash')
    if (bytes.byteLength > this.maxBytes) return
    const backing = bytes.buffer
    const owned = bytes.byteOffset === 0 && backing instanceof ArrayBuffer && backing.byteLength === bytes.byteLength
      ? bytes : Uint8Array.from(bytes)
    this.entries.set(GaiaSourceCache.key(hash), owned)
  }
  delete(hash: string) {
    this.entries.delete(GaiaSourceCache.key(hash))
  }
  clear() { this.entries.clear() }
}
