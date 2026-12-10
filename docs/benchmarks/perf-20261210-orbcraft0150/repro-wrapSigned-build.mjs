import { build } from 'vite'
import { resolve } from 'node:path'
for (const [name, target] of [['0.14.4', resolve('oc0144/package/dist/orbcraft.js')], ['0.15.0', null]]) {
  const out = await build({ configFile: false, logLevel: 'silent', root: process.cwd(), resolve: target ? { alias: { '@dajiaohuang/orbcraft': target } } : {}, build: { write: false, minify: true, lib: { entry: resolve('entry.js'), formats: ['es'], fileName: 'w' } } })
  const code = out[0].output[0].code
  const { brotliCompressSync } = await import('node:zlib')
  console.log(name, code.length, 'bytes minified,', brotliCompressSync(code).length, 'brotli, d3 geoMercator present:', /tan\(\(\w+\/2\+\w+\)\/2\)|mercator/i.test(code) || code.includes('clipExtent'))
}
