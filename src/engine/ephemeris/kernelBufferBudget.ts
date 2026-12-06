import { ByteBudget } from '@dajiaohuang/orbcraft/data/cache'

// Raw SPK buffers only: parser metadata, hashing/transport scratch and GPU
// allocations are separate. In the window this also charges managed workers.
export const MAX_KERNEL_BUFFER_BYTES = 768 * 1024 * 1024
// Installed kernels keep their reservation for the realm's lifetime; nothing is
// evicted, a reservation that does not fit is refused.
const kernelBuffers = new ByteBudget(MAX_KERNEL_BUFFER_BYTES)

export function reserveKernelBuffers(bytes: number): () => void {
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error('Invalid ephemeris buffer reservation')
  return kernelBuffers.reserve(bytes, () => new Error('Ephemeris kernel buffer budget exceeded (768 MiB including managed workers)')).release
}
