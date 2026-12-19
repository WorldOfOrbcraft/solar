import { InstancedMesh, Material, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three'

const matrix = new Matrix4()

/** Batch display markers; subtract the camera target in Float64 before the
 * instance buffer rounds to Float32. Picking keeps the original world meshes. */
export function updateBodyMarkerInstances(instances: InstancedMesh,
  meshes: ReadonlyMap<string, Mesh>, origin: Vector3) {
  // Runs in the render callback: compare the visible id sequence in place
  // instead of building per-frame arrays and a joined key.
  const previous = instances.userData.markerColorIds as string[] | undefined
  const ids = previous ?? []
  let count = 0
  let colorsChanged = !previous
  for (const [id, mesh] of meshes) {
    if (!mesh.visible || !(mesh.material as Material).visible) continue
    if (ids[count] !== id) colorsChanged = true
    count++
  }
  if (count > instances.instanceMatrix.count) throw new RangeError('Body marker instance budget exceeded')
  if (ids.length !== count) colorsChanged = true
  let index = 0
  for (const [id, mesh] of meshes) {
    if (!mesh.visible || !(mesh.material as Material).visible) continue
    mesh.updateMatrix()
    matrix.copy(mesh.matrix)
    matrix.elements[12] -= origin.x
    matrix.elements[13] -= origin.y
    matrix.elements[14] -= origin.z
    instances.setMatrixAt(index, matrix)
    if (colorsChanged) {
      instances.setColorAt(index, (mesh.material as MeshBasicMaterial).color)
      ids[index] = id
    }
    index++
  }
  ids.length = count
  instances.position.copy(origin)
  instances.count = count
  instances.visible = count > 0
  instances.instanceMatrix.needsUpdate = true
  if (colorsChanged && instances.instanceColor) instances.instanceColor.needsUpdate = true
  instances.userData.markerColorIds = ids
}
