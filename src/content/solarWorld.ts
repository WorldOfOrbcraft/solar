import {
  coreProfile, createRegistry, defineWorld, earthTimeSystem, spaceProfile,
  type AttributeDefinition, type ContentProfile, type WorldFrame,
} from '@dajiaohuang/orbcraft/content'
import { FACT_PARAMETERS } from './bodyFacts.ts'

export const label = (en: string, zh: string) => ({ en, zh })

const factAttributes: Record<string, AttributeDefinition> = Object.fromEntries(Object.entries(FACT_PARAMETERS).flatMap(([name, parameter]) => {
  const unit = parameter.unit.includes('|') ? undefined : parameter.unit
  return [
    [name, { kind: 'number', label: parameter.label, ...(unit ? { unit } : {}) }],
    [`${name}Sigma`, { kind: 'number', label: { en: `${parameter.label.en} uncertainty`, zh: `${parameter.label.zh}不确定度` }, min: 0, ...(unit ? { unit } : {}) }],
  ]
}))
factAttributes.semiMajorAxisUnit = { kind: 'enum', values: ['au', 'km'], label: label('Semi-major axis unit', '半长轴单位') }
factAttributes.gazetteerLatitude = { kind: 'enum', values: ['planetocentric', 'planetographic'], label: label('Latitude kind of the gazetteer coordinates', '地名辞典坐标的纬度类型') }

/**
 * What Solar adds to the library's `spaceProfile`, which supplies the body, spacecraft,
 * mission and discoverer types and the exploration event kinds. A definition here replaces
 * the library's one of the same id:
 * - `celestial-body` carries the cited physical and orbital parameters as attributes;
 * - `feature` adds the IAU approval year and keeps the IAU descriptor label;
 * - the relation types keep Solar's capitalised labels (shown as headings by `RelationList`;
 *   the library's are lower-case phrases) and Solar's narrower `discovered-by` targets.
 */
export const solarProfile: ContentProfile = {
  id: 'solar', label: label('Solar System', '太阳系'), uses: [spaceProfile],
  entityTypes: [
    { id: 'celestial-body', label: label('Celestial body', '天体'), attributes: factAttributes },
    { id: 'feature', extends: 'place', label: label('Surface feature or site', '地表地貌或地点'), attributes: {
      featureType: { kind: 'string', label: label('IAU descriptor', 'IAU 地貌类型') },
      diameterKm: { kind: 'number', unit: 'km', min: 0, label: label('Diameter', '直径') },
      minimumMapZoom: { kind: 'number', min: 0, label: label('Minimum map zoom', '最低地图缩放级别') },
      approvalYear: { kind: 'number', label: label('IAU approval year', 'IAU 批准年份') },
    } },
  ],
  relationTypes: [
    { id: 'orbits', label: label('Orbits', '环绕'), inverse: { id: 'orbited-by', label: label('Orbited by', '环绕天体') }, from: ['celestial-body'], to: ['celestial-body'] },
    { id: 'discovered-by', label: label('Discovered by', '发现者'), inverse: { id: 'discovered', label: label('Discovered', '发现的天体') }, from: ['celestial-body'], to: ['discoverer'] },
    { id: 'visited-by', label: label('Visited by', '探访任务或航天器'), inverse: { id: 'visited', label: label('Visited', '探访的天体') }, from: ['celestial-body'], to: ['spacecraft', 'mission'] },
    { id: 'feature-of', label: label('Surface feature of', '所在天体'), inverse: { id: 'has-feature', label: label('Surface features', '地表地名') }, from: ['feature'], to: ['celestial-body'] },
    { id: 'carries-out', label: label('Carries out', '执行任务'), inverse: { id: 'flown-by', label: label('Flown by', '执行航天器') }, from: ['spacecraft'], to: ['mission'] },
  ],
}

export const solarRegistry = createRegistry([coreProfile, solarProfile])

export function defineSolarWorld(frames: WorldFrame[]) {
  return {
    ...defineWorld({
      id: 'solar', title: label('Solar System', '太阳系'), nature: 'earth', primaryFrame: 'earth',
      time: earthTimeSystem, frames, profiles: [coreProfile],
    }),
    registry: solarRegistry,
  }
}
