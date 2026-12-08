// Minimal production-like static server for measurements: serves dist/ with
// brotli for text assets (as Vercel does), falls back to index.html for routes,
// and proxies missing /data/* to the hosted data origin like vercel.json's rewrite.
// Usage: node scripts/perf/serve.mjs [--dist dist] [--port 4173]
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'

const args = process.argv.slice(2)
const option = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback }
const root = option('--dist', 'dist')
const port = Number(option('--port', '4173'))
const dataOrigin = option('--data-origin', 'https://solar-atlas-data.vercel.app')
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain', '.xml': 'application/xml', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.bin': 'application/octet-stream',
}
const compressed = new Map()

async function file(path) {
  try { return (await stat(path)).isFile() ? path : undefined } catch { return undefined }
}

export function startServer() {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost')
    const pathname = decodeURIComponent(url.pathname)
    let path = normalize(join(root, pathname))
    if (!path.startsWith(normalize(root))) { response.writeHead(403).end(); return }
    let found = await file(path) ?? await file(join(path, 'index.html'))
    if (!found && pathname.startsWith('/data/')) {
      const upstream = await fetch(dataOrigin + pathname + url.search)
      const body = Buffer.from(await upstream.arrayBuffer())
      response.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'application/octet-stream', 'content-length': body.length })
      response.end(body)
      return
    }
    if (!found && !extname(pathname)) found = join(root, 'index.html')
    if (!found) { response.writeHead(404).end(); return }
    path = found
    const type = types[extname(path)] ?? 'application/octet-stream'
    const headers = { 'content-type': type, 'cache-control': path.includes(`${join(root, 'assets')}`) || path.includes(`${join(root, 'packs', 'solar')}${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache' }
    let body = await readFile(path)
    if (/text|json|javascript|svg|xml/.test(type) && /\bbr\b/.test(request.headers['accept-encoding'] ?? '')) {
      if (!compressed.has(path)) compressed.set(path, brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }))
      body = compressed.get(path)
      headers['content-encoding'] = 'br'
    }
    headers['content-length'] = body.length
    response.writeHead(200, headers)
    response.end(request.method === 'HEAD' ? undefined : body)
  })
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)))
}

if (import.meta.url === `file:///${process.argv[1].replaceAll('\\', '/')}` || process.argv[1].endsWith('serve.mjs')) {
  await startServer()
  console.log(`Serving ${root} at http://127.0.0.1:${port}/`)
}
