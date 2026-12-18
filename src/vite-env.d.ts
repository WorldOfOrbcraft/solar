/// <reference types="vite/client" />

declare const __SOLAR_PRODUCT_PROFILE__: 'full' | 'preview'
declare const __SOLAR_EPHEMERIS_MANIFEST__: ReturnType<typeof import('./engine/ephemeris/runtimeManifest').runtimeEphemerisManifest>
declare const __SOLAR_EPHEMERIS_PROFILE__: 'pages' | 'full'
declare const __SOLAR_DATA_ROOT__: string
declare const __SOLAR_SURFACE_IDS__: readonly (number | string)[]
declare const __SOLAR_WEB_EXECUTION__: 'backend' | 'segmented'

declare const __SOLAR_BUILD_INFO__: {
  version: string
  commitSha: string
  buildTime: string
  environment: string
  datasetVersion: string | null
}

// A raw import with a query of its own, so that it is not shared with another chunk.
declare module '*?raw&daylight' {
  const text: string
  export default text
}
