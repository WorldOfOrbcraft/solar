import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { majorBodiesById } from '../../data/majorBodies'
import { EARTH_MOON_MASS_PARTITION_EVIDENCE, JPL_APPROX_MODEL_EVIDENCE, SATELLITE_ORBIT_MODEL_EVIDENCE } from '../../engine/ephemeris/modelValidity'
import { useI18n } from '../../i18n/context'
import { bodyDisplayName } from '../../lib/bodyNames'
import { BUILD_INFO } from '../../lib/buildInfo'
import { datasetDisplayTimestamps } from '../../lib/datasetProvenance'
import { catalogStore } from '../../state/catalog-store'
import { DatasetCard } from '../catalog/DatasetCard'
import { EPHEMERIS_MANIFEST } from '../../engine/ephemeris/kernelStore'
import { PRODUCT_PROFILE } from '../../lib/productAvailability'
import { SourceCoverageReport } from './SourceCoverageReport'
import { fetchVerifiedJson } from '@dajiaohuang/orbcraft/data/verified'
const CometUncertaintyEvidence = lazy(() => import('./CometUncertaintyEvidence').then(module => ({ default: module.CometUncertaintyEvidence })))
const MessengerOrecon3Evidence = lazy(() => import('./MessengerOrecon3Evidence').then(module => ({ default: module.MessengerOrecon3Evidence })))

function OptionalEvidence({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <details className="evidence-module glass-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{title}</summary>
    {open && <Suspense fallback={<p role="status">…</p>}>{children}</Suspense>}
  </details>
}

const OrbitUncertainty = lazy(() => import('./OrbitUncertainty').then(module => ({ default: module.OrbitUncertainty })))
const DynamicsLaboratory = lazy(() => import('./DynamicsLaboratory').then(module => ({ default: module.DynamicsLaboratory })))
const OccultationLaboratory = lazy(() => import('./OccultationLaboratory').then(module => ({ default: module.OccultationLaboratory })))
const PckOrientationPanel = lazy(() => import('./PckOrientationPanel').then(module => ({ default: module.PckOrientationPanel })))
const SpkLimbPanel = lazy(() => import('./SpkLimbPanel').then(module => ({ default: module.SpkLimbPanel })))
const GaiaSky = lazy(() => import('./GaiaSky').then(module => ({ default: module.GaiaSky })))
const GaiaMotion = lazy(() => import('./GaiaMotion').then(module => ({ default: module.GaiaMotion })))
const ConicLaboratory = lazy(() => import('./ConicLaboratory').then(module => ({ default: module.ConicLaboratory })))
const LABORATORIES = [OrbitUncertainty, DynamicsLaboratory, OccultationLaboratory, PckOrientationPanel, SpkLimbPanel, GaiaSky, GaiaMotion, ConicLaboratory]

/** The column count of `.evidence-grid`, following its media queries in App.css. */
function gridColumns() {
  return window.matchMedia('(max-width: 620px)').matches ? 1 : window.matchMedia('(max-width: 980px)').matches ? 2 : 3
}

/**
 * Whether laboratory `index` starts with the page. The coverage report comes first in the grid.
 * In one column, a laboratory in row r starts at least r × 284 px below the top of the grid
 * (the module's minimum height of 270 px plus the 14 px gap), so those that can be within the
 * first screen start at once. In two or three columns the coverage report sets the first row's
 * height (643–797 px at 1440 and 1920 px wide), so only the laboratories beside it in the first
 * row start at once. Decided before the first render, so no measurement re-renders the page.
 */
function startsWithPage(index: number, columns: number) {
  if (columns > 1) return index + 1 < columns
  return (index + 1) * 284 < window.innerHeight
}

/**
 * The laboratories that start with the page load inside the shared boundary, as before, so the
 * first screen is unchanged. The others hold a placeholder and load when the reader scrolls
 * near them: within a screen height in one column, within half a screen in two or three, where
 * a placeholder is as tall as the shortest row of laboratories measured (`.evidence-placeholder`
 * in App.css) so that rows further down are not counted as near before the rows above load.
 */
function Laboratories() {
  const slots = useRef<(HTMLElement | null)[]>([])
  const [columns] = useState(gridColumns)
  const [eager] = useState(() => LABORATORIES.map((_, index) => startsWithPage(index, columns)))
  const [shown, setShown] = useState(eager)
  useEffect(() => {
    if (shown.every(Boolean)) return
    const observer = new IntersectionObserver(entries => {
      const near = entries.filter(entry => entry.isIntersecting).map(entry => slots.current.indexOf(entry.target as HTMLElement))
      if (near.length) setShown(current => current.map((value, index) => value || near.includes(index)))
    }, { rootMargin: `0px 0px ${Math.round(window.innerHeight / (columns > 1 ? 2 : 1))}px 0px` })
    shown.forEach((value, index) => { const slot = slots.current[index]; if (!value && slot) observer.observe(slot) })
    return () => observer.disconnect()
  }, [shown, columns])
  return LABORATORIES.map((Laboratory, index) => {
    const placeholder = <section ref={element => { slots.current[index] = element }} className="evidence-module evidence-placeholder glass-panel" aria-busy="true"><p role="status">…</p></section>
    if (!shown[index]) return <Fragment key={index}>{placeholder}</Fragment>
    return eager[index] ? <Laboratory key={index} /> : <Suspense key={index} fallback={placeholder}><Laboratory /></Suspense>
  })
}

type ValidationReport = {
  passed?: boolean
  validObjects?: number
  rejectedObjects?: number
  rejectedFraction?: number
  numericRanges?: Record<string, [number, number]>
  invariants?: Record<string, boolean | number>
}

type ScientificValidationReport = {
  passed: boolean | null
  generatedAt: string
  runner: { totalTests: number; passedTests: number; failedTests: number }
  modelWindow?: { planetaryApproximation: string; outsideWindow: string }
  benchmarks?: Record<string, { passed?: boolean; count?: number; source?: string; contract?: string; residualContract?: string }>
  build?: { commitSha?: string }
}

export function EvidenceWorkspace() {
  const catalog = catalogStore.useStore()
  const { t, language } = useI18n()
  const [validation, setValidation] = useState<ValidationReport | null>(null)
  const [scientificValidation, setScientificValidation] = useState<ScientificValidationReport | null>(null)
  const satelliteNames = (bodyIds: string[]) => bodyIds.map((bodyId) => {
    const body = majorBodiesById.get(bodyId)
    return body ? bodyDisplayName(body, language) : bodyId
  }).join(' · ')
  const validationRoot = catalog.manifest?.releasePath
  useEffect(() => {
    if (!validationRoot) return
    const controller = new AbortController()
    // A few kilobytes in practice; the bound only stops an unexpected body.
    void fetchVerifiedJson<ValidationReport>({ url: `${validationRoot}/validation-report.json` }, { maximumBytes: 4 * 1024 * 1024, signal: controller.signal })
      .then(setValidation)
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setValidation(null)
      })
    return () => controller.abort()
  }, [validationRoot])
  useEffect(() => {
    const controller = new AbortController()
    void fetchVerifiedJson<ScientificValidationReport>({ url: `${import.meta.env.BASE_URL}scientific-validation.json` }, { maximumBytes: 4 * 1024 * 1024, signal: controller.signal })
      .then(setScientificValidation)
      .catch((error: unknown) => { if (!(error instanceof DOMException && error.name === 'AbortError')) setScientificValidation(null) })
    return () => controller.abort()
  }, [])
  const activeValidation = validationRoot ? validation : null
  const validationRuleCount = useMemo(() => Object.values(activeValidation?.invariants ?? {}).filter((value) => value === true || (typeof value === 'number' && value > 0)).length, [activeValidation])
  const timestamps = catalog.manifest ? datasetDisplayTimestamps(catalog.manifest) : null

  return <div className="workspace-page evidence-workspace">
    <div className="page-heading"><div><span className="eyebrow">{t('evidenceKicker')}</span><h1>{t('about')}</h1><p>{t('educationalWarning')}</p></div></div>
    <div className="evidence-grid">
      <SourceCoverageReport />
      {/* Static modules after the lazy laboratories share their boundary, so they appear
          with them instead of being pushed down when the laboratories load (CLS). */}
      <Suspense fallback={<p role="status">…</p>}>
      <Laboratories />
      <OptionalEvidence title={language === 'zh' ? '彗星不确定度来源详情' : 'Comet uncertainty source details'}><CometUncertaintyEvidence /></OptionalEvidence>
      <OptionalEvidence title={language === 'zh' ? 'MESSENGER 历史重建误差资料' : 'MESSENGER historical reconstruction uncertainty'}><MessengerOrecon3Evidence /></OptionalEvidence>
      <section className="evidence-module glass-panel">
        <div className="module-heading"><span>{t('physicalEphemerides')}</span><em>JPL SPK</em></div>
        <p>{t('ephemerisBoundary')}</p><p>{t('ephemerisTimeBoundary')}</p>
        <p className="checksum">{EPHEMERIS_MANIFEST.id}</p>
        <details><summary>{t('source')} · {EPHEMERIS_MANIFEST.files.length}</summary>
          {EPHEMERIS_MANIFEST.files.map((file) => <p className="checksum" key={file.id}><a href={file.source} target="_blank" rel="noreferrer">{file.id}</a><br />SHA-256 {file.sha256}</p>)}
        </details>
        <p>{t('fallbackModelDetails')}</p>
      </section>
      <section className="evidence-module glass-panel"><div className="module-heading"><span>{t('provenance')}</span><em>{t('dataLayer').toUpperCase()}</em></div><DatasetCard /></section>

      <section className="evidence-module glass-panel"><div className="module-heading"><span>{t('validation')}</span><em className={activeValidation?.passed ? 'pass' : ''}>{activeValidation ? (activeValidation.passed ? t('validationPass') : t('validationReview')) : t('validationMissing')}</em></div>{activeValidation ? <>
        {PRODUCT_PROFILE === 'preview' && <p className="preview-source-boundary">{t('previewSourceBoundary')}</p>}
        <div className="hero-metric"><strong>{(activeValidation.validObjects ?? 0).toLocaleString()}</strong><span>{t('validatedRecords')}</span></div>
        <div className="metric-grid"><Metric label={t('rejected')} value={(activeValidation.rejectedObjects ?? 0).toLocaleString()} /><Metric label={t('rejectedFraction')} value={`${((activeValidation.rejectedFraction ?? 0) * 100).toFixed(3)}%`} /></div>
        <div className="invariant-list">{Object.entries(activeValidation.invariants ?? {}).map(([key, value]) => <div key={key}><i className={value ? 'pass' : 'fail'} />{key}<strong>{String(value)}</strong></div>)}</div>
      </> : <p className="muted-copy">{t('installV3Dataset')}</p>}</section>

      <section className="evidence-module scientific-validation glass-panel"><div className="module-heading"><span>{t('modelValidation')}</span><em className={scientificValidation?.passed ? 'pass' : ''}>{scientificValidation ? scientificValidation.passed === null ? t('validationMissing') : scientificValidation.passed ? t('validationPass') : t('validationReview') : t('loading')}</em></div>{scientificValidation ? <><div className="hero-metric"><strong>{scientificValidation.runner.passedTests}/{scientificValidation.runner.totalTests}</strong><span>{t('publicScientificChecks')}</span></div><div className="scientific-check-list">{Object.entries(scientificValidation.benchmarks ?? {}).map(([name, benchmark]) => <div key={name}><i className={benchmark.passed ? 'pass' : ''} /><span><strong>{name}</strong><small>{benchmark.source ?? benchmark.contract ?? benchmark.residualContract}</small></span><b>{benchmark.passed ? t('validationPass') : t('validationReview')}</b></div>)}</div><p className="fine-print">{t('modelValidityWindow')}: {scientificValidation.modelWindow?.planetaryApproximation ?? '—'} · {t('generated')} {new Date(scientificValidation.generatedAt).toLocaleString(language === 'zh' ? 'zh-CN' : 'en')}</p><a className="validation-page-link" href={`${import.meta.env.BASE_URL}${language === 'zh' ? 'zh/' : ''}validation/`}>{t('openValidationPage')} ↗</a></> : <p className="muted-copy">{t('scientificValidationUnavailable')}</p>}</section>

      <section className="evidence-module model-provenance glass-panel"><div className="module-heading"><span>{t('planetaryApproximationId')}</span><em>JPL</em></div><dl className="identity-list"><div><dt>{t('model')}</dt><dd>{JPL_APPROX_MODEL_EVIDENCE.id}</dd></div><div><dt>{t('approximationType')}</dt><dd>{t('fittedKeplerianWithRates')}</dd></div><div><dt>{t('coordinateFrame')}</dt><dd>{t('j2000MeanEclipticFrame')}</dd></div><div><dt>{t('sourceTimeScale')}</dt><dd>{JPL_APPROX_MODEL_EVIDENCE.sourceTimeScale}</dd></div><div><dt>{t('applicationTimeHandling')}</dt><dd>{t('utcDerivedNumericJd')}</dd></div><div><dt>{t('modelValidityWindow')}</dt><dd>{JPL_APPROX_MODEL_EVIDENCE.validFrom} / {JPL_APPROX_MODEL_EVIDENCE.validTo}</dd></div><div><dt>{t('earthOrbitSeedRepresentation')}</dt><dd>{t('earthMoonBarycenterPoint')}</dd></div><div><dt>{t('renderedEarthPointRepresentation')}</dt><dd>{t('derivedEarthGeocenterPoint')}</dd></div></dl><a className="validation-page-link" href={JPL_APPROX_MODEL_EVIDENCE.sourceUrl} target="_blank" rel="noreferrer">{JPL_APPROX_MODEL_EVIDENCE.source} ↗</a></section>

      <section className="evidence-module model-provenance glass-panel"><div className="module-heading"><span>{t('earthMoonSystemModelId')}</span><em>DE440 GM</em></div><dl className="identity-list"><div><dt>{t('model')}</dt><dd>{EARTH_MOON_MASS_PARTITION_EVIDENCE.id}</dd></div><div><dt>{t('earthGm')}</dt><dd>{EARTH_MOON_MASS_PARTITION_EVIDENCE.earthGm} {EARTH_MOON_MASS_PARTITION_EVIDENCE.unit}</dd></div><div><dt>{t('moonGm')}</dt><dd>{EARTH_MOON_MASS_PARTITION_EVIDENCE.moonGm} {EARTH_MOON_MASS_PARTITION_EVIDENCE.unit}</dd></div><div><dt>{t('massPartitionFormula')}</dt><dd>{t('massWeightedPartition')}</dd></div><div><dt>{t('precisionBoundary')}</dt><dd>{t('massPartitionBoundary')}</dd></div></dl><a className="validation-page-link" href={EARTH_MOON_MASS_PARTITION_EVIDENCE.sourceUrl} target="_blank" rel="noreferrer">{EARTH_MOON_MASS_PARTITION_EVIDENCE.source} ↗</a><span className="checksum">SHA-256 {EARTH_MOON_MASS_PARTITION_EVIDENCE.sourceSha256}</span></section>

      <section className="evidence-module model-provenance glass-panel"><div className="module-heading"><span>{t('satelliteOrbitModelId')}</span><em>{t('meanElements')}</em></div><dl className="identity-list"><div><dt>{t('model')}</dt><dd>{SATELLITE_ORBIT_MODEL_EVIDENCE.id}</dd></div><div><dt>{t('satellitePropagation')}</dt><dd>{t('meanAnomalyOnly')}</dd></div><div><dt>{t('satelliteSourcedBodies')}</dt><dd>{satelliteNames(SATELLITE_ORBIT_MODEL_EVIDENCE.sourcedBodies)}</dd></div><div><dt>{t('satelliteIllustrativeBodies')}</dt><dd>{satelliteNames(SATELLITE_ORBIT_MODEL_EVIDENCE.illustrativeBodies)}</dd></div><div><dt>{t('moonCenterHandling')}</dt><dd>{t('moonCenterPartition')}</dd></div><div><dt>{t('omittedEffects')}</dt><dd>{t('satelliteOmittedEffects')}</dd></div><div><dt>{t('precisionBoundary')}</dt><dd>{t('satelliteMeanElementsWarning')}</dd></div></dl><a className="validation-page-link" href={SATELLITE_ORBIT_MODEL_EVIDENCE.sourceUrl} target="_blank" rel="noreferrer">{SATELLITE_ORBIT_MODEL_EVIDENCE.source} ↗</a></section>

      <section className="evidence-module build-identity glass-panel">
        <div className="module-heading"><span>{t('buildIdentity')}</span><em>BUILD</em></div>
        <dl className="identity-list">
          <div><dt>{t('appVersion')}</dt><dd>v{BUILD_INFO.version}</dd></div>
          <div><dt>{t('commitSha')}</dt><dd className="checksum">{BUILD_INFO.commitSha}</dd></div>
          <div><dt>{t('buildTime')}</dt><dd>{new Date(BUILD_INFO.buildTime).toLocaleString(language === 'zh' ? 'zh-CN' : 'en')}</dd></div>
          <div><dt>{t('deployment')}</dt><dd>{BUILD_INFO.environment}</dd></div>
          <div><dt>{t('dataset')}</dt><dd>{catalog.manifest?.version ?? t('noDataset')}</dd></div>
          <div><dt>{t('parserVersion')}</dt><dd>{catalog.provenance?.parserVersion ?? catalog.manifest?.parserVersion ?? '—'}</dd></div>
          <div><dt>{t('mpcSnapshot')}</dt><dd>{timestamps ? new Date(timestamps.sourceLastModifiedAt).toLocaleString(language === 'zh' ? 'zh-CN' : 'en') : '—'}</dd></div>
          {timestamps?.generatedAt && <div><dt>{t('dataGenerated')}</dt><dd>{new Date(timestamps.generatedAt).toLocaleString(language === 'zh' ? 'zh-CN' : 'en')}</dd></div>}
          <div><dt>{t('validationRules')}</dt><dd>{activeValidation ? validationRuleCount : '—'}</dd></div>
        </dl>
        <div className="identity-links"><a href="https://github.com/WorldOfOrbcraft/solar" target="_blank" rel="noreferrer">{t('githubSource')} ↗</a><a href="https://github.com/WorldOfOrbcraft/solar/blob/main/CHANGELOG.md" target="_blank" rel="noreferrer">{t('changelog')} ↗</a><a href={`${import.meta.env.BASE_URL}${language === 'zh' ? 'zh/' : ''}privacy/`} target="_blank" rel="noreferrer">{t('privacyPolicy')} ↗</a><a href="https://github.com/WorldOfOrbcraft/solar/issues/new/choose" target="_blank" rel="noreferrer">{t('reportIssue')} ↗</a></div>
      </section>

      <section className="evidence-module architecture-card glass-panel"><div className="module-heading"><span>{t('architecture')}</span><em>{t('engineLayer').toUpperCase()}</em></div><div className="architecture-flow"><div><b>{t('dataLayer')}</b><span>{t('mpcSnapshot')}</span><span>SHA-256</span><span>{t('binaryShards')}</span></div><i>→</i><div><b>{t('engineLayer')}</b><span>{t('externalClock')}</span><span>{t('cancellableWorkers')}</span><span>{t('sharedResolver')}</span></div><i>→</i><div><b>{t('viewsLayer')}</b><span>{t('catalogPoints')}</span><span>{t('focusTrajectories')}</span><span>{t('elementSpaceLabel')}</span></div></div></section>

      <section className="evidence-module contract-module glass-panel"><div className="module-heading"><span>{t('scientificContract')}</span><em>MODELS</em></div><dl className="contract-list"><div><dt>{t('majorPlanets')}</dt><dd>{t('majorPlanetsContract')}</dd></div><div><dt>{t('curatedBodies')}</dt><dd>{t('curatedBodiesContract')}</dd></div><div><dt>{t('smallBodies')}</dt><dd>{t('smallBodiesContract')}</dd></div><div><dt>{t('spacecraft')}</dt><dd>{t('spacecraftContract')}</dd></div><div><dt>{t('events')}</dt><dd>{t('eventsContract')}</dd></div><div><dt>{t('mission')}</dt><dd>{t('missionsContract')}</dd></div><div><dt>{t('sceneLinks')}</dt><dd>{t('sceneLinksContract')}</dd></div></dl></section>

      <section className="evidence-module source-links glass-panel"><div className="module-heading"><span>{t('source')}</span><em>PRIMARY</em></div><a href="https://www.minorplanetcenter.net/iau/MPCORB.html" target="_blank" rel="noreferrer"><span>MPCORB</span><small>{t('mpcSourceDescription')}</small><b>↗</b></a><a href="https://ssd-api.jpl.nasa.gov/doc/sbdb.html" target="_blank" rel="noreferrer"><span>JPL SBDB API</span><small>{t('sbdbSourceDescription')}</small><b>↗</b></a><a href="https://ssd.jpl.nasa.gov/planets/approx_pos.html" target="_blank" rel="noreferrer"><span>JPL approximate positions</span><small>{t('jplSourceDescription')}</small><b>↗</b></a><a href="https://ssd.jpl.nasa.gov/sats/elem/" target="_blank" rel="noreferrer"><span>JPL satellite mean elements</span><small>{t('jplSatelliteSourceDescription')}</small><b>↗</b></a><a href="https://ssd-api.jpl.nasa.gov/doc/horizons.html" target="_blank" rel="noreferrer"><span>NASA/JPL Horizons</span><small>{t('satelliteMeanElementsWarning')}</small><b>↗</b></a><a href={EARTH_MOON_MASS_PARTITION_EVIDENCE.sourceUrl} target="_blank" rel="noreferrer"><span>NAIF/JPL DE440 GM</span><small>{t('de440GmSourceDescription')}</small><b>↗</b></a></section>

      <section className="evidence-module glass-panel"><div className="module-heading"><span>{t('openSource')}</span><em>MIT</em></div><p className="large-copy">{t('openSourceCopy')}</p><p className="fine-print">{t('copyrightCopy')}</p></section>
      </Suspense>
    </div>
  </div>
}

function Metric({ label, value }: { label: string; value: string }) { return <div className="metric"><span>{label}</span><strong>{value}</strong></div> }
