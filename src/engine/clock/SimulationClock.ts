import { frameLoop, throttle, type FrameLoop, type Throttled } from '@dajiaohuang/orbcraft/data/concurrency'
import { todayJulianDay } from '../../lib/julianDate'

export type ClockSnapshot = {
  julianDay: number
  isPlaying: boolean
  rateDaysPerSecond: number
  revision: number
  seekRevision: number
}

type Listener = () => void

/**
 * Animation-time clock that lives outside React. Subscribers are notified at a
 * deliberately bounded cadence; renderers may read `getJulianDay()` every frame.
 */
export class SimulationClock {
  private julianDay = todayJulianDay()
  private rateDaysPerSecond = 30
  private isPlaying = false
  private loop: FrameLoop | null = null
  // A seek restarts integration: the next frame's elapsed time is not applied.
  private discardElapsed = false
  private revision = 0
  private seekRevision = 0
  private listeners = new Set<Listener>()
  private frameListeners = new Set<(julianDay: number) => void>()
  // Playback publishes at most once per interval, with a trailing publish of the latest state.
  private readonly publishDuringPlayback: Throttled<[]>
  private snapshot: ClockSnapshot = {
    julianDay: this.julianDay,
    isPlaying: this.isPlaying,
    rateDaysPerSecond: this.rateDaysPerSecond,
    revision: this.revision,
    seekRevision: this.seekRevision,
  }

  constructor(publishIntervalMs = 125) {
    this.publishDuringPlayback = throttle(() => this.publish(), publishIntervalMs)
  }

  getJulianDay = () => this.julianDay

  getSnapshot = (): ClockSnapshot => this.snapshot

  subscribe = (listener: Listener) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Render positions at the clock's frame cadence without publishing React UI. */
  subscribeFrames = (listener: (julianDay: number) => void) => {
    this.frameListeners.add(listener)
    return () => { this.frameListeners.delete(listener) }
  }

  seek(julianDay: number) {
    if (!Number.isFinite(julianDay)) return
    this.julianDay = julianDay
    this.discardElapsed = true
    this.seekRevision += 1
    this.publish()
  }

  setRate(rateDaysPerSecond: number) {
    if (!Number.isFinite(rateDaysPerSecond)) return
    this.rateDaysPerSecond = Math.max(-20_000, Math.min(20_000, rateDaysPerSecond))
    this.publish()
  }

  play() {
    if (this.isPlaying) return
    this.isPlaying = true
    this.discardElapsed = false
    this.publish()
    // The first frame applies no elapsed time.
    this.loop = frameLoop(this.tick)
  }

  pause() {
    if (!this.isPlaying) return
    this.isPlaying = false
    this.loop?.stop()
    this.loop = null
    this.publishDuringPlayback.cancel()
    this.publish()
  }

  toggle() {
    if (this.isPlaying) this.pause()
    else this.play()
  }

  dispose() {
    this.pause()
    this.listeners.clear()
    this.frameListeners.clear()
  }

  private tick = (elapsedMs: number) => {
    if (this.discardElapsed) this.discardElapsed = false
    else {
      const elapsedSeconds = Math.min(elapsedMs / 1000, 0.25)
      this.julianDay += elapsedSeconds * this.rateDaysPerSecond
    }
    for (const listener of this.frameListeners) listener(this.julianDay)
    this.publishDuringPlayback()
  }

  private publish() {
    this.revision += 1
    this.snapshot = {
      julianDay: this.julianDay,
      isPlaying: this.isPlaying,
      rateDaysPerSecond: this.rateDaysPerSecond,
      revision: this.revision,
      seekRevision: this.seekRevision,
    }
    for (const listener of this.listeners) listener()
  }
}

export const simulationClock = new SimulationClock()
