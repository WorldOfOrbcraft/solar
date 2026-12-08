import type * as THREE from 'three'

type ProgramState = { currentProgram?: { isReady?: () => boolean } }
type Drawable = THREE.Object3D & { material?: THREE.Material | THREE.Material[] }

const materialsOf = (object: Drawable) => object.material === undefined ? [] : Array.isArray(object.material) ? object.material : [object.material]

/**
 * Lets the shader programs of materials new to a scene compile and link off the main thread
 * before the draw that first uses them. With `KHR_parallel_shader_compile`, `compile` only queues
 * the work and a program's `isReady` asks without waiting: `pending()` is then true while a
 * material about to be drawn has a program still linking, and the caller skips the draw (the
 * previous picture stays) until `onReady`, instead of stalling that draw for the whole link.
 * Programs of hidden objects are queued too but not waited for. Without the extension
 * (SwiftShader, some drivers) a program cannot be asked without waiting, so the gate does
 * nothing and the draw compiles as it always did.
 */
export function createProgramGate(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, onReady: () => void) {
  if (!renderer.extensions.has('KHR_parallel_shader_compile')) return { pending: () => false, dispose: () => undefined }
  const known = new WeakSet<THREE.Material>()
  const linking = new Set<THREE.Material>()
  let timer = 0
  const ready = (material: THREE.Material) => (renderer.properties.get(material) as ProgramState).currentProgram?.isReady?.() ?? true
  const hasNewMaterial = () => {
    let found = false
    scene.traverse(object => { if (!found) found = materialsOf(object as Drawable).some(material => !known.has(material)) })
    return found
  }
  // Whether a material that the next draw uses is still linking.
  const drawWaits = () => {
    for (const material of linking) if (ready(material)) linking.delete(material)
    if (!linking.size) return false
    let waits = false
    scene.traverseVisible(object => {
      if (!waits) waits = materialsOf(object as Drawable).some(material => material.visible && linking.has(material))
    })
    return waits
  }
  const poll = () => {
    timer = 0
    if (drawWaits()) timer = window.setTimeout(poll, 10)
    else onReady()
  }
  return {
    pending() {
      if (timer) return true
      if (hasNewMaterial()) {
        // compile() prepares every material under the scene, as a draw would, without drawing.
        for (const material of renderer.compile(scene, camera)) {
          known.add(material)
          if (!ready(material)) linking.add(material)
        }
      }
      if (!drawWaits()) return false
      timer = window.setTimeout(poll, 10)
      return true
    },
    dispose() {
      if (timer) window.clearTimeout(timer)
      timer = 0
      linking.clear()
    },
  }
}
