// Handedness of the 3D Explorer: one proper rotation from ECLIPJ2000 into the scene (src/lib/sceneFrame3d.ts) shared by
// every buffer writer, prograde orbits counter-clockwise from ecliptic north, the default camera reading like the 2D map,
// picking and re-projection, the globes' IAU turn (not mirrored, spinning prograde) and Saturn's ring plane.
// Run: node --experimental-strip-types --test tests/handedness-3d.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as THREE from 'three'
import { equatorialToEcliptic } from '@dajiaohuang/orbcraft/geodesy/obliquity'
import { eclipticFromScene, SCENE_FROM_ECLIPTIC, sceneFromEcliptic, writeSceneFromEcliptic, type SceneVec3 } from '../src/lib/sceneFrame3d.ts'
import { bodyFixedFromLocal, bodyFixedOrientation, globeAttitude, globeOrientation, rotateByQuaternion, sceneFromBodyFixed, scenePole,
  type Vec3 } from '../src/lib/observedAttitude.ts'
import { updateTrajectoryLineGeometry } from '../src/lib/trajectoryScene3d.ts'
import { updateCatalogPointGeometry, updateCurrentPointGeometry } from '../src/lib/pointGeometry3d.ts'
import { updateTrailBatch } from '../src/lib/trailBatches3d.ts'
import { CurrentPositions } from '../src/lib/currentPositions.ts'
import { loadPckOrientation } from '../src/data/loaders/pckOrientation.ts'
import type { AsteroidRecord, CelestialBody, TrajectorySample } from '../src/types.ts'

const pck = readFileSync(resolve(import.meta.dirname, '../src/data/pck00011.tpc'))
const models = await loadPckOrientation(pck.buffer.slice(pck.byteOffset, pck.byteOffset + pck.byteLength))
const DEG = Math.PI / 180
const near = (actual: number, expected: number, tolerance: number, label: string) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} not within ${tolerance} of ${expected}`)
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const angle = (a: Vec3, b: Vec3) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b)) / DEG
const determinant = (a: Vec3, b: Vec3, c: Vec3) => dot(a, cross(b, c))

// Earth's heliocentric ECLIPJ2000 direction from the Sun's mean longitude (280.460° + 0.9856474°/d, Astronomical
// Almanac low-precision formula): real, prograde, enough for a handedness check.
function earth(days: number): SceneVec3 {
  const lambda = (280.46 + 0.9856474 * days + 180) * DEG
  return [Math.cos(lambda), Math.sin(lambda), 0]
}
const EARTH_ORBIT = Array.from({ length: 13 }, (_, k) => earth(k * 30))
const flat = (vectors: readonly SceneVec3[]) => Float64Array.from(vectors.flat())
const body = (id: string): CelestialBody => ({ id, name: id, kind: 'planet', color: '#ffffff', size: 1, source: 'custom' } as CelestialBody)

test('scene frame: one proper rotation, ecliptic north up, inverse exact', () => {
  const [a, b, c] = [sceneFromEcliptic([1, 0, 0]), sceneFromEcliptic([0, 1, 0]), sceneFromEcliptic([0, 0, 1])]
  assert.equal(determinant(a, b, c), 1)
  assert.deepEqual([...a, ...b, ...c].map((_, i) => [a, b, c][i % 3][Math.floor(i / 3)] + 0), [...SCENE_FROM_ECLIPTIC])
  assert.deepEqual(c.map(v => v + 0), [0, 1, 0], 'ecliptic north is scene +Y (OrbitControls up)')
  for (const v of [[0.3, -1.7, 0.4], [-2, 5, -9]] as SceneVec3[]) {
    assert.deepEqual(eclipticFromScene(sceneFromEcliptic(v)), v)
    assert.deepEqual([...writeSceneFromEcliptic(new Float32Array(5), 2, ...v).subarray(2)], [...new Float32Array(sceneFromEcliptic(v))])
  }
})

test('orbit points: a prograde orbit turns counter-clockwise about scene +Y in every buffer writer', () => {
  const coordinates = flat(EARTH_ORBIT)
  const expected = Float32Array.from(EARTH_ORBIT.flatMap(sceneFromEcliptic))
  // Trails (per-body lines), trail batches (origin = a scene-space camera target), bulk points and catalog points.
  const line = updateTrajectoryLineGeometry(new THREE.BufferGeometry(), coordinates)
  assert.deepEqual([...line.getAttribute('position').array], [...expected])
  const target = new THREE.Vector3(0.25, -0.5, 0.75)
  const batch = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial())
  updateTrailBatch(batch, [{ body: body('earth'), coordinates } as TrajectorySample], false, target)
  const batchPositions = batch.geometry.getAttribute('position')
  for (let k = 0; k < EARTH_ORBIT.length; k++) {
    const world = new THREE.Vector3().fromBufferAttribute(batchPositions, k).add(batch.position)
    near(world.distanceTo(new THREE.Vector3(...sceneFromEcliptic(EARTH_ORBIT[k]))), 0, 1e-6, `trail batch vertex ${k}`)
  }
  const current = new CurrentPositions(EARTH_ORBIT.length, () => body('earth'), (i, axis) => EARTH_ORBIT[i][axis])
  const points = updateCurrentPointGeometry(new THREE.BufferGeometry(), current, Uint32Array.from(EARTH_ORBIT.keys()))
  assert.deepEqual([...points.getAttribute('position').array].slice(0, expected.length), [...expected])
  const origin = { x: 0.1, y: -0.2, z: 0.05 }
  const records = EARTH_ORBIT.map(() => ({ isPha: false, isNeo: false }) as AsteroidRecord)
  const catalog = updateCatalogPointGeometry(new THREE.BufferGeometry(), coordinates, records, origin)
  const relative = Float32Array.from(EARTH_ORBIT.flatMap(([x, y, z]) => sceneFromEcliptic([x - origin.x, y - origin.y, z - origin.z])))
  assert.deepEqual([...catalog.getAttribute('position').array].slice(0, relative.length), [...relative])
  // Angular momentum of the drawn polyline: along +Y, i.e. counter-clockwise seen from above.
  let momentum: Vec3 = [0, 0, 0]
  for (let k = 0; k + 1 < EARTH_ORBIT.length; k++) {
    const p = Array.from(expected.subarray(k * 3, k * 3 + 3)) as unknown as Vec3, q = Array.from(expected.subarray(k * 3 + 3, k * 3 + 6)) as unknown as Vec3
    const step = cross(p, q)
    momentum = [momentum[0] + step[0], momentum[1] + step[1], momentum[2] + step[2]]
  }
  assert.ok(momentum[1] > 0 && Math.abs(momentum[0]) < 1e-6 && Math.abs(momentum[2]) < 1e-6, `momentum ${momentum}`)
})

// The camera as resetCameraToFit leaves it (OrbitControls.update looks at the target with up +Y).
function defaultCamera(aspect = 1.5) {
  const camera = new THREE.PerspectiveCamera(42, aspect, 0.01, 100)
  camera.position.set(0.16, 0.48, 1).setLength(4)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  return camera
}
const screen = (camera: THREE.Camera, v: SceneVec3) => { const p = new THREE.Vector3(...sceneFromEcliptic(v)).project(camera); return [p.x, p.y, p.z] as const }

test('camera: the default view reads like the 2D map (x right, y up) and a prograde orbit runs counter-clockwise on screen', () => {
  const camera = defaultCamera()
  const [rx, ry] = screen(camera, [1, 0, 0]), [ux, uy] = screen(camera, [0, 1, 0]), [ox, oy] = screen(camera, [0, 0, 0])
  assert.ok(rx - ox > 0.2 && Math.abs(ry - oy) < Math.abs(rx - ox), 'ecliptic +x to the right')
  assert.ok(uy - oy > 0.05 && Math.abs(ux - ox) < uy - oy, 'ecliptic +y up the screen (away from the viewer)')
  const [, ny] = screen(camera, [0, 0, 0.5])
  assert.ok(ny > oy, 'ecliptic north up')
  // Signed area of Earth's projected orbit, screen y up: positive = counter-clockwise.
  let area = 0
  for (let k = 0; k < 12; k++) {
    const [ax, ay] = screen(camera, EARTH_ORBIT[k]), [bx, by] = screen(camera, EARTH_ORBIT[k + 1])
    area += ax * by - bx * ay
  }
  assert.ok(area > 0, `signed area ${area}`)
  // Re-projection: NDC back to the scene and to ECLIPJ2000 lands on the same point.
  for (const v of EARTH_ORBIT.slice(0, 4)) {
    const [x, y, z] = screen(camera, v)
    const back = eclipticFromScene(new THREE.Vector3(x, y, z).unproject(camera).toArray() as unknown as SceneVec3)
    near(Math.hypot(back[0] - v[0], back[1] - v[1], back[2] - v[2]), 0, 1e-5, 'unproject')
  }
})

test('picking: a ray through a body marker\'s projected pixel hits that marker, placed by the shared rotation', () => {
  const camera = defaultCamera()
  const meshes = EARTH_ORBIT.slice(0, 6).map((v, k) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8))
    mesh.position.fromArray(writeSceneFromEcliptic(new Float64Array(3), 0, ...v))
    mesh.scale.setScalar(0.05)
    mesh.userData.bodyId = `p${k}`
    mesh.updateMatrixWorld()
    return mesh
  })
  const raycaster = new THREE.Raycaster()
  for (const [k, v] of EARTH_ORBIT.slice(0, 6).entries()) {
    const [x, y] = screen(camera, v)
    raycaster.setFromCamera(new THREE.Vector2(x, y), camera)
    assert.equal(raycaster.intersectObjects(meshes, false)[0]?.object.userData.bodyId, `p${k}`)
  }
})

test('globes: the IAU turn is the exact frame composition, unmirrored, and the body spins prograde about its pole', () => {
  for (const [naif, et] of [[399, 0], [499, 8e8], [599, 1.2e8], [699, -3e8]] as const) {
    const rotation = models.evaluate(naif, et)!.j2000ToBodyFixed
    const q = globeOrientation(rotation)!
    const image = (local: Vec3) => rotateByQuaternion(local, q)
    for (const local of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.3, -0.5, 0.8]] as Vec3[]) {
      near(angle(image(local), sceneFromBodyFixed(bodyFixedFromLocal(local), rotation)), 0, 1e-9, `${naif} local ${local}`)
    }
    near(determinant(image([1, 0, 0]), image([0, 1, 0]), image([0, 0, 1])), 1, 1e-9, `${naif} determinant`)
    near(angle(image([0, 1, 0]), scenePole(rotation)!), 0, 1e-9, `${naif} north`)
    // Ten minutes later the prime meridian has moved eastward: (p0 × p1) · pole > 0 in the scene (the real spin sense).
    const later = models.evaluate(naif, et + 600)!.j2000ToBodyFixed
    const p0 = sceneFromBodyFixed([1, 0, 0], rotation), p1 = sceneFromBodyFixed([1, 0, 0], later)
    assert.ok(dot(cross(p0, p1), scenePole(rotation)!) > 0, `${naif} spins prograde`)
  }
  // Earth at J2000.0: a camera on the Sun line sees the subsolar point at the disc centre.
  const rotation = models.evaluate(399, 0)!.j2000ToBodyFixed
  const sun: Vec3 = [Math.cos(280.37 * DEG), Math.sin(280.37 * DEG), 0]
  const attitude = globeAttitude(sun, rotation)!
  near(angle(rotateByQuaternion(attitude.lightLocal, attitude.quaternion), sceneFromEcliptic(sun)), 0, 1e-9, 'subsolar faces the Sun')
  // Seen from ecliptic north, Earth's north pole leans away from the Sun at the December solstice (northern winter).
  const pole = scenePole(rotation)!
  assert.ok(dot(pole, sceneFromEcliptic(sun)) < 0, 'northern winter at J2000.0')
})

test('Saturn ring: normal on the IAU pole, ring plane = Saturn\'s equator, ~28° from the ecliptic', () => {
  const at = models.evaluate(699, 8e8)!
  const turn = bodyFixedOrientation(at.j2000ToBodyFixed)!
  const normal = rotateByQuaternion([0, 0, 1], turn)
  const ra = at.poleRightAscensionDegrees * DEG, dec = at.poleDeclinationDegrees * DEG
  const poleEcliptic = equatorialToEcliptic([Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)]) as unknown as Vec3
  near(angle(normal, sceneFromEcliptic(poleEcliptic)), 0, 1e-9, 'ring normal = IAU pole from RA/Dec')
  near(angle(rotateByQuaternion([1, 0, 0], turn), sceneFromBodyFixed([1, 0, 0], at.j2000ToBodyFixed)), 0, 1e-9, 'ring x = 0° E')
  near(angle(normal, rotateByQuaternion([0, 1, 0], globeOrientation(at.j2000ToBodyFixed)!)), 0, 1e-9, 'ring normal = globe north')
  const tilt = angle(normal, [0, 1, 0])
  assert.ok(tilt > 27.5 && tilt < 28.6, `tilt to the ecliptic ${tilt}`)
  // Ring opening toward the Sun: B ≈ 0 near the 2025 equinox (ET 2025-05-06 ≈ 8.0e8 s), so the Sun lies near the plane.
  near(dot(normal, sceneFromEcliptic([Math.cos(353 * DEG), Math.sin(353 * DEG), 0])), 0, 0.06, 'ring edge-on near equinox')
})
