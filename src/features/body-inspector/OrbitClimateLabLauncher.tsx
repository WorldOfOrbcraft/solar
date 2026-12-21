import { useId, useState } from 'react'
import { useI18n } from '../../i18n/context'
import type { TranslationKey } from '../../i18n/en'
import type { OrbClimateLabScenario } from '../../orbClimateLab'
import type { CelestialBody } from '../../types'

const SCENARIOS: { id: OrbClimateLabScenario; label: TranslationKey }[] = [
  { id: 'earth', label: 'climateLabScenarioEarth' },
  { id: 'gas', label: 'climateLabScenarioGas' },
  { id: 'ice', label: 'climateLabScenarioIce' },
  { id: 'star', label: 'climateLabScenarioStar' },
  { id: 'titan', label: 'climateLabScenarioTitan' },
  { id: 'airless', label: 'climateLabScenarioAirless' },
  { id: 'lava', label: 'climateLabScenarioLava' },
  { id: 'huronian', label: 'climateLabScenarioHuronian' },
  { id: 'cryogenian', label: 'climateLabScenarioCryogenian' },
]

// Illustrative pairing only: each preset is a generic scenario, not a model of the named body.
const AIRLESS_IDS = new Set(['mercury', 'moon', 'ceres', 'europa', 'ganymede', 'callisto'])

export function climateScenarioForBody(body: Pick<CelestialBody, 'id' | 'kind'>): OrbClimateLabScenario | null {
  if (body.id === 'earth') return 'earth'
  if (body.id === 'sun') return 'star'
  if (body.id === 'jupiter' || body.id === 'saturn') return 'gas'
  if (body.id === 'uranus' || body.id === 'neptune') return 'ice'
  if (body.id === 'titan') return 'titan'
  if (body.id === 'io') return 'lava'
  if (AIRLESS_IDS.has(body.id) || body.kind === 'asteroid') return 'airless'
  return null
}

type Status = 'idle' | 'loading' | 'error'

export function OrbitClimateLabLauncher({ body }: { body: CelestialBody }) {
  const { t } = useI18n()
  const matched = climateScenarioForBody(body)
  const [override, setOverride] = useState<{ bodyId: string; scenario: OrbClimateLabScenario } | null>(null)
  const [status, setStatus] = useState<Status>('idle')
  const selectId = useId()
  const noteId = `${selectId}-note`
  const scenario = override?.bodyId === body.id ? override.scenario : matched ?? 'earth'

  async function launch() {
    if (status === 'loading') return
    setStatus('loading')
    try {
      await import('../../orbClimateLab.js')
      const open = window.openOrbClimateLab
      if (typeof open !== 'function') throw new Error('openOrbClimateLab is not installed')
      open({ scenario, host: 'Solar' })
      setStatus('idle')
    } catch {
      setStatus('error')
    }
  }

  return <div className="science-callout climate-lab-launcher" data-testid="orb-climate-lab-launcher">
    <span aria-hidden="true">◍</span>
    <div>
      <strong>{t('climateLabTitle')}</strong>
      <p id={noteId}>{matched === scenario ? t('climateLabMatched') : matched ? t('climateLabChanged') : t('climateLabNoMatch')} {t('climateLabIllustrative')}</p>
      <label className="sr-only" htmlFor={selectId}>{t('climateLabScenario')}</label>
      <div className="field">
        <select id={selectId} value={scenario} aria-describedby={noteId} onChange={(event) => setOverride({ bodyId: body.id, scenario: event.target.value as OrbClimateLabScenario })}>
          {SCENARIOS.map((item) => <option key={item.id} value={item.id}>{t(item.label)}</option>)}
        </select>
      </div>
      <div className="profile-actions">
        <button type="button" onClick={launch} disabled={status === 'loading'} aria-busy={status === 'loading'}>
          {status === 'loading' ? t('climateLabLoading') : `◍ ${t('climateLabOpen')}`}
        </button>
      </div>
      <p className="fine-print" role="status">{status === 'error' ? t('climateLabUnavailable') : ''}</p>
    </div>
  </div>
}
