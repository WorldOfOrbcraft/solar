import { useMemo, useState } from 'react'
import { localized } from '@dajiaohuang/orbcraft/content'
import { FACT_ORDER, FACT_PARAMETERS, factUnitLabel, formatFactValue } from '../../content/bodyFacts'
import { useSolarBodies } from '../../content/solarPack'
import { useI18n } from '../../i18n/context'
import { uiActions, uiStore } from '../../state/ui-store'
import { parameterLabel, referenceIndex } from '../reference/referenceData'
import { ObservedComparisonSlot } from './ObservedComparisonSlot'
import '../reference/reference.css'

const DEFAULT_BODIES = ['earth', 'mars']
const MAX_BODIES = 6

/** Side-by-side table of cited physical and orbital parameters for up to six bodies. */
export function CompareWorkspace() {
  const { language, t } = useI18n()
  const zh = language === 'zh'
  const chosen = uiStore.useStore(state => state.compareBodies)
  const wanted = chosen.length ? chosen : DEFAULT_BODIES
  // The outline lists the bodies with facts; the table waits for their full items (sources).
  const { outline, pack, failed } = useSolarBodies(wanted)
  const [candidate, setCandidate] = useState('')
  const choices = useMemo(() => outline && referenceIndex(outline), [outline])
  const index = useMemo(() => pack && referenceIndex(pack), [pack])
  const options = useMemo(() => choices?.bodiesWithFacts
    .map(entity => ({ id: entity.id, name: localized(entity.name, language) || entity.id }))
    .sort((a, b) => a.name.localeCompare(b.name, language)) ?? [], [choices, language])
  const bodies = wanted.filter(id => index?.entities.has(id))

  const header = <header className="timeline-header">
    <div>
      <h1>{zh ? '天体对比' : 'Compare bodies'}</h1>
      <p>{zh ? '并排比较带出处的物理与轨道参数。每个数值都链接到原始来源；空白表示该天体在本批审定数据中没有此项。' : 'Compare cited physical and orbital parameters side by side. Every value links to its source; a blank means the reviewed data has no value for that body.'}</p>
    </div>
  </header>
  if (failed) return <div className="workspace-page compare-workspace">{header}<p role="alert">{zh ? '无法读取参考数据。' : 'Reference data could not be loaded.'}</p></div>
  if (!index) return <div className="workspace-page compare-workspace">{header}<p role="status">{t('loading')}</p></div>

  const facts = new Map(bodies.map(id => [id, new Map(index.facts(id).map(fact => [fact.name, fact]))]))
  const rows = FACT_ORDER.filter(name => bodies.some(id => facts.get(id)?.has(name)))
  const setBodies = (next: string[]) => uiActions.setCompareBodies(next)

  return <div className="workspace-page compare-workspace">
    {header}
    <section className="glass-panel" style={{ padding: 'clamp(12px, 2.2vw, 24px)' }} aria-label={zh ? '选择天体' : 'Choose bodies'}>
      <div className="compare-picker">
        {bodies.map(id => <span key={id} className="compare-chip">
          <strong>{localized(index.entities.get(id)?.name, language) || id}</strong>
          <button className="quiet-button" aria-label={zh ? `移除 ${localized(index.entities.get(id)?.name, language)}` : `Remove ${localized(index.entities.get(id)?.name, language)}`}
            disabled={bodies.length <= 1} onClick={() => setBodies(bodies.filter(item => item !== id))}>×</button>
        </span>)}
        <label className="field"><span className="oc-sr-only">{zh ? '添加天体' : 'Add a body'}</span>
          <select value={candidate} disabled={bodies.length >= MAX_BODIES} onChange={event => {
            const id = event.target.value
            setCandidate('')
            if (id) setBodies([...bodies, id])
          }}>
            <option value="">{bodies.length >= MAX_BODIES ? (zh ? `最多 ${MAX_BODIES} 个` : `Up to ${MAX_BODIES}`) : (zh ? '添加天体…' : 'Add a body…')}</option>
            {options.filter(option => !bodies.includes(option.id)).map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </label>
      </div>
    </section>
    <ObservedComparisonSlot ids={bodies} index={index} />
    <section className="glass-panel compare-scroll" style={{ marginTop: 16, padding: 'clamp(12px, 2.2vw, 24px)' }}>
      <table className="reference-table">
        <caption className="oc-sr-only">{zh ? '参数对比表' : 'Parameter comparison'}</caption>
        <thead><tr><th scope="col">{zh ? '参数' : 'Parameter'}</th>{bodies.map(id => <th key={id} scope="col">{localized(index.entities.get(id)?.name, language) || id}</th>)}</tr></thead>
        <tbody>{rows.map(name => <tr key={name}>
          <th scope="row">{parameterLabel(name, language)}<br /><small>{FACT_PARAMETERS[name]?.group === 'orbit' ? (zh ? '轨道' : 'orbit') : (zh ? '物理' : 'physical')}</small></th>
          {bodies.map(id => {
            const fact = facts.get(id)?.get(name)
            if (!fact) return <td key={id} aria-label={zh ? '无数据' : 'No value'}>—</td>
            return <td key={id}>
              <data value={fact.value}>{formatFactValue(fact.value)}</data>{fact.sigma !== undefined && <> ± {formatFactValue(fact.sigma)}</>} {factUnitLabel(name, index.entities.get(id)?.attributes, language)}
              {fact.source?.url && <> <a href={fact.source.url} target="_blank" rel="noreferrer" title={fact.claim?.links[0]?.quote} aria-label={zh ? `${fact.source.title}（新窗口）` : `${fact.source.title} (opens in a new tab)`}>↗</a></>}
            </td>
          })}
        </tr>)}</tbody>
      </table>
      <p className="fine-print">{zh
        ? '数值照出处原样记录，不做单位以外的换算。轨道根数来自不同历元与参考面（JPL 行星近似根数、卫星平根数、SBDB 密切根数），仅供量级比较。'
        : 'Values are recorded as the source prints them, with no change beyond units. Orbital elements come from different epochs and reference planes (JPL planetary approximate elements, satellite mean elements, SBDB osculating elements) and are for order-of-magnitude comparison.'}</p>
    </section>
  </div>
}
