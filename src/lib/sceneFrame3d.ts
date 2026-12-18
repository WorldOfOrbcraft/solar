// The 3D Explorer's scene frame: how Solar ECLIPJ2000 (right-handed, AU, x toward the J2000 equinox, z toward
// ecliptic north) is drawn in three.js world axes (right-handed, Y up). One definition for every writer: body markers,
// the live position upload, the Sun, trails, the bulk and catalog points, Lagrange markers, the Saturn ring and the
// globes' turn (observedAttitude). Pure arithmetic, no three.js (tests/handedness-3d.test.ts).
//
//   scene = (x, z, −y) of ECLIPJ2000            ecliptic = (x, −z, y) of the scene
//
// This is the rotation by −90° about +X (determinant +1), so the scene is the Solar System itself and not its mirror
// image: ecliptic north is scene +Y (OrbitControls' up), and seen from ecliptic north the planets orbit
// counter-clockwise. The default camera stands on the scene's +Z side (ecliptic −y) above the plane, so ecliptic +x
// is to the right and +y away from the viewer, as on the 2D map (x right, y up).

export type SceneVec3 = readonly [number, number, number]
type Writable = { [index: number]: number }

/** Write the scene components of the ECLIPJ2000 vector (x, y, z) into `out` at `offset`. Every buffer writer uses this. */
export function writeSceneFromEcliptic<T extends Writable>(out: T, offset: number, x: number, y: number, z: number): T {
  out[offset] = x
  out[offset + 1] = z
  out[offset + 2] = -y
  return out
}

/** ECLIPJ2000 vector to scene coordinates. */
export function sceneFromEcliptic([x, y, z]: SceneVec3): [number, number, number] {
  return writeSceneFromEcliptic([0, 0, 0], 0, x, y, z)
}

/** Scene vector to ECLIPJ2000 (the transpose, i.e. inverse, of `sceneFromEcliptic`). */
export function eclipticFromScene([x, y, z]: SceneVec3): [number, number, number] {
  return [x, -z, y]
}

/** Row-major matrix of `sceneFromEcliptic`, for tests and documentation. */
export const SCENE_FROM_ECLIPTIC: readonly number[] = Object.freeze([1, 0, 0, 0, 0, 1, 0, -1, 0])
