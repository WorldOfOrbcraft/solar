import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { copySharedChunks, firstScreenGuard, splitModules } from '@dajiaohuang/orbcraft/bundler'
import { ephemerisProfile } from './src/data/ephemerisProfile.ts'
import { productProfile } from './src/data/productProfile.ts'
import { productDelivery } from './scripts/lib/product-delivery.ts'
import { runtimeEphemerisManifest } from './src/engine/ephemeris/runtimeManifest.ts'
import { packRuntimeJson } from './scripts/lib/pack-runtime-json.ts'

type BuildInfo = {
  version: string
  commitSha: string
  buildTime: string
  environment: string
  datasetVersion: string | null
}

function loadBuildInfo(): BuildInfo {
  const cachePath = resolve('.cache/solar-build-info.json')
  if (existsSync(cachePath)) return JSON.parse(readFileSync(cachePath, 'utf8')) as BuildInfo
  const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version: string }
  let commitSha = 'unknown'
  try { commitSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() } catch { /* Git is optional in packaged builds. */ }
  return {
    version: packageJson.version,
    commitSha,
    buildTime: new Date().toISOString(),
    environment: 'development',
    datasetVersion: null,
  }
}

export default defineConfig(({ command }) => {
  const segmented = process.env.SOLAR_ATLAS_WEB_EXECUTION === 'segmented'
  const base = segmented ? '/' : '/solar/'
  const delivery = productDelivery(process.env.SOLAR_ATLAS_PRODUCT_PROFILE, process.env.SOLAR_ATLAS_EPHEMERIS_PROFILE)
  const manifestModule = resolve('src/data/selectedEphemerisManifest.ts').replace(/\\/g, '/')
  // Use a Vite root-relative URL: a Windows drive path becomes a forbidden
  // file:// import in the development browser, although bundling accepts it.
  const runtimeDecoder = '/src/data/runtimeJson.ts'
  const compactModules = new Set(['ephemerisBodies.json', 'satelliteCatalog.json'].map(name => resolve('src/data', name).replace(/\\/g, '/')))
  const compact = (value: unknown, declaration: string) => `import { unpackRuntimeJson } from ${JSON.stringify(runtimeDecoder)}; ${declaration} unpackRuntimeJson(${JSON.stringify(packRuntimeJson(JSON.parse(JSON.stringify(value))))})`
  const manifestPlugin = () => ({
    name: 'solar-selected-runtime-manifest',
    load(id: string) {
      // Replace before import traversal: eager fallback initialization cannot
      // be eliminated by substituting a conditional constant alone.
      if (id.replace(/\\/g, '/') === manifestModule) {
        return compact(runtimeEphemerisManifest(delivery.manifest), 'export const selectedEphemerisManifest =')
      }
    },
    // JSON has already been parsed by Vite. Replace only these default-import
    // registries; their checked-in source JSON remains independently auditable.
    transform(_code: string, id: string) {
      // Vite's dev import analysis skips JSON, so added imports would bypass
      // base-path rewriting. Keep normal JSON modules during development.
      if (command === 'build' && compactModules.has(id.replace(/\\/g, '/'))) return { code: compact(JSON.parse(readFileSync(id, 'utf8')), 'export default'), map: null }
    },
  })

  const buildInfo = loadBuildInfo()
  // The first data requests of a page wait for the app script to run. Ask for the ones the page
  // is about to make while that script loads: the release manifest and provenance on every
  // route, the checksum map on routes that show the catalog sample and the content outline on
  // routes that show it. The app still fetches and verifies each file itself; a preload only
  // lets that fetch find the response already on its way.
  const firstRequestPreload = () => ({
    name: 'solar-first-request-preload',
    apply: 'build' as const,
    transformIndexHtml(html: string) {
      if (!segmented || process.env.SOLAR_ATLAS_CATALOG_URL || !buildInfo.datasetVersion) return html
      const release = `${base}data/asteroids/releases/${encodeURIComponent(buildInfo.datasetVersion)}/`
      const script = `(function(){var d=document,r=${JSON.stringify(release)},b=${JSON.stringify(base)},m=location.search.match(/[?&]page=([^&#]*)/),p=m&&m[1];` +
        `function f(h){var l=d.createElement('link');l.rel='preload';l.as='fetch';l.crossOrigin='anonymous';l.href=h;d.head.appendChild(l)}` +
        `f(r+'manifest.json');f(r+'provenance.json');if(p==='catalog'||p==='elements')f(r+'checksums.json');` +
        `if(p==='timeline'||p==='compare'){f(b+'packs/solar.outline.json');f(b+'packs/solar.chunks.json')}})()`
      // Last in <head>, so it runs once the stylesheet is in: placed first, the preloads competed
      // with the stylesheet and the app script and delayed the first paint by 100–180 ms (mobile).
      return html.replace('</head>', `  <script>${script}</script>
  </head>`)
    },
  })

  // copySharedChunks() copies a small chunk that lazy chunks share into each of them, so that each loads in one request.
  // Up to 1,536 bytes for a part of d3-geo: the one the surface map shares with the triaxial body's chunk renders at
  // 1,274 bytes, and without the copy every map would cost a second request for it.
  const d3Part = (ids: readonly string[]) => ids.every(id => id.replace(/\\/g, '/').includes('/node_modules/d3-'))
  // Rolldown adds its runtime module to chunks without an import that the module graph lists, so the guard would
  // report it in every worker entry; it is the bundler's own code, not a module of the site.
  const rolldownRuntime = (id: string) => id.replace(/^\0/, '') === 'rolldown/runtime.js'

  return {
    // d3-geo and d3-array ship as one module each, and a bundler places whole modules: without
    // the split, what the lazy surface map uses of d3-geo (its projections, the library's
    // registry, guides and geodesy) would land in the d3-geo chunk that solarPack loads on most
    // pages. splitModules() cuts them into a module per declaration group (build only). No
    // worker imports d3, so worker.plugins does without it.
    plugins: [manifestPlugin(), firstRequestPreload(), splitModules(), copySharedChunks(), copySharedChunks({ maxBytes: 1536, include: d3Part }), firstScreenGuard({ allow: rolldownRuntime }), react()],
    resolve: { dedupe: ['three'] },
    worker: { plugins: () => [manifestPlugin(), copySharedChunks(), firstScreenGuard({ allow: rolldownRuntime })] },
    base,
    publicDir: command === 'serve' ? 'public' : false,
    // Immutable science archives are not code inputs. Large generated trees
    // stall module transforms and hold Windows handles across publication.
    server: { watch: { ignored: ['**/.cache/**', '**/public/data/**', '**/dist/**', '**/.dataset-test-*/**',
      '**/test-results/**', '**/test-results-preview/**', '**/test-results-vercel/**'] } },
    define: {
      // Pages is a static snapshot even when a developer's .env contains the
      // full client's backend URL. Never carry that endpoint into this build.
      ...(delivery.product === 'preview' || segmented ? { 'import.meta.env.VITE_SOLAR_API_BASE_URL': JSON.stringify('') } : {}),
      __SOLAR_WEB_EXECUTION__: JSON.stringify(segmented ? 'segmented' : 'backend'),
      // Only the small availability index belongs in the inspector. Imagery and the full
      // manifest are fetched lazily by the reader shared with the 3D scene.
      __SOLAR_SURFACE_IDS__: JSON.stringify(existsSync('public/packs/solar/surfaces/manifest.json')
        ? (JSON.parse(readFileSync('public/packs/solar/surfaces/manifest.json', 'utf8')) as { bodies: { id: string; naif: number }[] })
          .bodies.flatMap(body => [body.id, body.naif])
        : []),
      __SOLAR_BUILD_INFO__: JSON.stringify(buildInfo),
      __SOLAR_PRODUCT_PROFILE__: JSON.stringify(productProfile(process.env.SOLAR_ATLAS_PRODUCT_PROFILE)),
      __SOLAR_EPHEMERIS_PROFILE__: JSON.stringify(ephemerisProfile(process.env.SOLAR_ATLAS_EPHEMERIS_PROFILE)),
      __SOLAR_DATA_ROOT__: JSON.stringify(segmented ? process.env.SOLAR_ATLAS_CATALOG_URL ?? '' : delivery.product === 'preview' ? `${base}${delivery.catalogDirectory}` : ''),
    },
    build: {
      rolldownOptions: { output: { codeSplitting: { groups: [{
        // Keep the gas shader library independently cacheable in the lazy 3D view.
        name: 'procedural-planets',
        test: (id) => id.replace(/\\/g, '/').includes('/node_modules/procedural-planets/'),
        includeDependenciesRecursively: false,
      }, {
        // Both render libraries extend Three classes at module initialization.
        name: 'three',
        test: (id) => id.replace(/\\/g, '/').includes('/node_modules/three/'),
        includeDependenciesRecursively: false,
      }, {
        // Keep scientific registries cacheable across unrelated changes to the app shell.
        name: 'ephemeris-registry',
        // The compact-JSON decoder travels with the data it decodes; left to the
        // default splitter it can land in a chunk that imports this one, creating an
        // initialization cycle (registry → decoder chunk → registry data undefined).
        test: (id) => id.replace(/\\/g, '/') === manifestModule || compactModules.has(id.replace(/\\/g, '/')) || id.replace(/\\/g, '/').endsWith('/src/data/runtimeJson.ts'),
        includeDependenciesRecursively: false,
      }, {
        // Everything the entry imports statically is loaded on every first screen anyway: one
        // chunk instead of a dozen small ones the default splitter cuts out of it whenever a lazy
        // route shares a module with the shell (first screen 14 → 4 requests, fewer bytes).
        name: 'shell',
        tags: ['$initial'],
      }] } } },
    },
  }
})
