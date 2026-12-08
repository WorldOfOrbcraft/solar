import { createBodyPositionResolver } from './ephemeris'
import { getRelativePositions } from './referenceFrame'
import { packedCurrentPositions } from './currentPositions'
import type { BodyId,CelestialBody,Vector3 } from '../types'

export function buildCurrentPositions(params: {
  bodies: CelestialBody[]
  bodiesById: Map<BodyId, CelestialBody>
  referenceId: BodyId
  julianDay: number
  resolveBodyPosition?: (id: BodyId) => Vector3
}) {
  const resolve = params.resolveBodyPosition ?? createBodyPositionResolver(params.bodiesById, params.julianDay)
  const relativePositions = getRelativePositions(params.bodies, params.referenceId, resolve)
  const coordinates = new Float64Array(relativePositions.length * 3)
  const positionedBodies: CelestialBody[] = []
  for (let index = 0; index < relativePositions.length; index++) {
    const { body, position } = relativePositions[index]
    positionedBodies.push(body)
    coordinates[index * 3] = position.x; coordinates[index * 3 + 1] = position.y; coordinates[index * 3 + 2] = position.z
  }
  const currentPositions = packedCurrentPositions(positionedBodies, coordinates)
  const positionedIds = new Set(positionedBodies.map(body => body.id))
  return {
    currentPositions,
    trajectoryUnavailableBodyIds: [],
    missingBodyIds: params.bodies.filter(body => !positionedIds.has(body.id)).map(body => body.id),
    maxDistance: currentPositions.maxDistance(),
  }
}
