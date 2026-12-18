// Isolated fixture server for tests/observed-3d-render.mjs. Reuses Solar's root vite.config.ts (defines, manifest plugin,
// React) with the root moved here. Solar's own public/ is served read-only (ephemerides, surface pack). The surface pack
// goes through a logging + fault-injection middleware: stored bytes as they are (no Content-Encoding), optional delay,
// injected HTTP 500 or corrupted bytes per file, and a request log (incl. aborted responses) at /__fx/log.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { mergeConfig, type ConfigEnv, type Plugin, type UserConfig } from 'vite'
import base from '../../vite.config.ts'

const solar = resolve(import.meta.dirname, '../..')
const surfaces = resolve(solar, 'public/packs/solar/surfaces')
const TYPES: Record<string, string> = { '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.gz': 'application/octet-stream' }
type Fault = { delayMs: number; delayMatch: string; fail: string[]; corrupt: string[] }
const fault: Fault = { delayMs: 0, delayMatch: '', fail: [], corrupt: [] }
const log: { t: number; file: string; status: number; bytes: number; aborted: boolean; fault?: string }[] = []

const fixturePack = (): Plugin => ({
  name: 'observed-3d-fixture-pack',
  configureServer(server) {
    server.middlewares.use('/__fx/', (request, response) => {
      const url = new URL(request.url ?? '/', 'http://x')
      if (url.pathname === '/fault') {
        fault.delayMs = Number(url.searchParams.get('delayMs') ?? 0)
        fault.delayMatch = url.searchParams.get('delayMatch') ?? ''
        fault.fail = (url.searchParams.get('fail') ?? '').split(',').filter(Boolean)
        fault.corrupt = (url.searchParams.get('corrupt') ?? '').split(',').filter(Boolean)
      } else if (url.pathname === '/clear') log.length = 0
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ fault, log }))
    })
    server.middlewares.use('/solar/packs/solar/surfaces/', (request, response, next) => {
      const name = decodeURIComponent((request.url ?? '').split('?')[0].replace(/^\//, ''))
      const file = resolve(surfaces, name)
      if (!file.startsWith(surfaces) || !existsSync(file) || !statSync(file).isFile()) return next()
      const entry = { t: Date.now(), file: name, status: 200, bytes: 0, aborted: false } as (typeof log)[number]
      log.push(entry)
      response.on('close', () => { if (!response.writableFinished) entry.aborted = true })
      const send = () => {
        if (fault.fail.some(f => name === f)) { entry.status = 500; entry.fault = 'fail'; response.statusCode = 500; response.end('injected failure'); return }
        response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
        response.setHeader('Cache-Control', 'no-store')
        if (fault.corrupt.some(f => name === f)) {
          entry.fault = 'corrupt'
          const chunks: Buffer[] = []
          createReadStream(file).on('data', c => chunks.push(c as Buffer)).on('end', () => {
            const bytes = Buffer.concat(chunks); bytes[bytes.length >> 1] ^= 0xff; entry.bytes = bytes.length; response.end(bytes)
          })
          return
        }
        entry.bytes = statSync(file).size
        createReadStream(file).pipe(response)
      }
      if (fault.delayMs > 0 && (!fault.delayMatch || name.includes(fault.delayMatch))) setTimeout(() => { if (!response.destroyed) send(); else entry.aborted = true }, fault.delayMs)
      else send()
    })
  },
})

export default async (env: ConfigEnv) => {
  const config = (typeof base === 'function' ? await base(env) : base) as UserConfig
  return mergeConfig(config, {
    root: import.meta.dirname,
    publicDir: resolve(solar, 'public'),
    plugins: [fixturePack()],
    // Solar's manifest plugin imports its decoder by a root-relative URL (/src/...), which must still reach Solar's src.
    resolve: { alias: [{ find: /^\/src\//, replacement: `${solar.replace(/\\/g, '/')}/src/` }] },
    server: { port: 5296, strictPort: true, fs: { allow: [solar] }, watch: { ignored: ['**/public/**', '**/runs/**'] } },
    cacheDir: resolve(solar, '.local/observed-3d-validation/.vite'),
    logLevel: 'warn',
  })
}
