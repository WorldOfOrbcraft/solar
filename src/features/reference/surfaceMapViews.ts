// Views of the surface-feature map, shared with the `smap` URL parameter. Kept free of
// orbcraft and d3 so that the URL code does not pull the map into the first screen.
export const SURFACE_MAP_VIEWS = ['equirectangular', 'mollweide', 'orthographic', 'north-polar', 'south-polar', 'azimuthal-equidistant'] as const
export type SurfaceMapView = typeof SURFACE_MAP_VIEWS[number]

/** The camera of a map that has been panned or zoomed: where it looks (planetocentric east longitude and latitude, degrees) and the zoom (0 = the fitted view, 2^zoom times its scale). */
export type SurfaceCamera = { longitude: number; latitude: number; zoom: number }
export const SURFACE_ZOOM_LIMITS = { min: 0, max: 5 } as const

export const isSurfaceMapView = (value: unknown): value is SurfaceMapView =>
  typeof value === 'string' && (SURFACE_MAP_VIEWS as readonly string[]).includes(value)
