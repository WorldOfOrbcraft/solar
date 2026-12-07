import { memoLastAsync } from '@dajiaohuang/orbcraft/data/cache'
import { Generation } from '@dajiaohuang/orbcraft/render/worker'
import { ScreenPointIndex } from './screenPointIndex'

type Read = (row: number) => { x: number; y: number } | null

/** Build on demand in bounded batches; repeated clicks reuse (or join) the index
 * for the same source and key. A changed camera, epoch or draw range cancels the
 * build; a newer click only stops an older click from answering. */
export class CooperativeScreenPicker {
  private readonly clicks = new Generation()
  private readonly build = memoLastAsync(async (signal: AbortSignal, _source: object, _key: unknown, width: number, height: number, count: number,
    read: Read, valid: () => boolean, yieldBatch: () => Promise<void>) => {
    const index = new ScreenPointIndex(width, height, count)
    for (let start = 0; start < count; start += 2048) {
      signal.throwIfAborted()
      if (!valid()) throw new DOMException('Picking target was removed', 'AbortError')
      for (let row = start; row < Math.min(start + 2048, count); row++) {
        const point = read(row)
        if (point) index.add(row, point.x, point.y)
      }
      if (start + 2048 < count) await yieldBatch()
    }
    return index
  }, (previous, next) => previous[0] === next[0] && Object.is(previous[1], next[1]))

  supersede() { this.clicks.bump() }
  cancel() { this.supersede(); this.build.clear() }
  async nearest(source: object, key: unknown, width: number, height: number, count: number,
    read: Read, valid: () => boolean, x: number, y: number,
    yieldBatch: () => Promise<void> = () => new Promise(resolve => setTimeout(resolve, 0))) {
    const click = this.clicks.bump()
    const current = () => this.clicks.isCurrent(click) && valid()
    if (!current()) return -1
    let index: ScreenPointIndex
    try { index = await this.build(source, key, width, height, count, read, valid, yieldBatch) }
    catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return -1
      throw error
    }
    return current() ? index.nearest(x, y, 7) : -1
  }
}
