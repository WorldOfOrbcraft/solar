import type { CatalogPointMode } from '../engine/ephemeris/catalogPoints'

/** Calls over orbcraft's WorkerRpc protocol. `initialize` replaces the worker's element
 * set; `compute` propagates it to one epoch and reports progress as partial replies. */
export type CatalogPointWorkerRequest =
  | { op: 'initialize'; elements: Float64Array }
  | { op: 'compute'; julianDay: number; mode: CatalogPointMode }

export type CatalogPointWorkerResponse =
  | { op: 'initialized' }
  | { op: 'computed'; julianDay: number; mode: CatalogPointMode; positions: Float64Array }
