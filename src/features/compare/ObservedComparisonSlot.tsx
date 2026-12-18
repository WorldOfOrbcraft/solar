// The observed-sphere section of the compare page, as a light shell: heading, introduction and a reserved space. The
// section itself (ObservedComparison: shared surface reader, Orbcraft planet discs) is a separate chunk that is fetched
// only after the shell is near the viewport and the browser is idle, so the comparison table and everything above it are
// never waiting for it. A failure to load or draw it stays inside this section.
import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../../i18n/context'
import type { ReferenceIndex } from '../reference/referenceData'
import './ObservedComparison.css'

const ObservedComparison = lazy(() => import('./ObservedComparison').then(module => ({ default: module.ObservedComparison })))

class SectionBoundary extends Component<{ zh: boolean; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed
      ? <p role="alert" className="fine-print">{this.props.zh ? '无法载入实测球面视图；上方的参数表不受影响。' : 'The observed-sphere view could not be loaded. The parameter table above is not affected.'}</p>
      : this.props.children
  }
}

/** Calls `start` once the element is within `margin` of the viewport, and then in an idle moment. */
function useWhenNear(ref: React.RefObject<Element | null>, margin: number, start: () => void) {
  useEffect(() => {
    const element = ref.current
    if (!element) return
    let idle: number | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const go = () => {
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(start, { timeout: 1500 })
      else timer = setTimeout(start, 200)
    }
    const observer = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { observer?.disconnect(); go() } }, { rootMargin: `${margin}px` })
      : null
    if (observer) observer.observe(element)
    else go()
    return () => {
      observer?.disconnect()
      if (idle !== undefined) cancelIdleCallback(idle)
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [ref, margin, start])
}

export function ObservedComparisonSlot({ ids, index }: { ids: readonly string[]; index: ReferenceIndex }) {
  const { language } = useI18n()
  const zh = language === 'zh'
  const ref = useRef<HTMLElement>(null)
  const [armed, setArmed] = useState(false)
  const arm = useCallback(() => setArmed(true), [])
  useWhenNear(ref, 240, arm)
  return <section ref={ref} className="glass-panel observed-comparison" aria-labelledby="observed-comparison-title" data-testid="observed-comparison-section" data-armed={armed ? 'true' : 'false'}>
    <h2 id="observed-comparison-title">{zh ? '实测球面 · 同一比例' : 'Observed spheres · one scale'}</h2>
    <p className="fine-print">{zh
      ? '所选天体按各自半径画在同一线性比例上，球面是图包里的实测全球颜色图（不是效果图）。图包没有的天体只画直径轮廓，小于 1 像素的天体不画，在图下用文字注明。'
      : 'The chosen bodies at one linear scale by their radii. The spheres carry the measured global colour images of the shared surface pack, not artwork. A body the pack lacks gets a diameter outline only; one under 1 px is not drawn and is named under the figure.'}</p>
    {armed
      ? <SectionBoundary zh={zh}>
        <Suspense fallback={<p role="status" className="fine-print oc-compare-reserve">{zh ? '载入球面视图…' : 'Loading the sphere view…'}</p>}>
          <ObservedComparison ids={ids} index={index} />
        </Suspense>
      </SectionBoundary>
      : <div className="oc-compare-reserve" aria-hidden="true" />}
  </section>
}
