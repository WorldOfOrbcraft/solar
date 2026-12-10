// Reviewed body parameters published in the Solar content pack. Each value is an
// entity attribute with an optional `<name>Sigma` uncertainty and a cited claim
// `fact-<body>-<name>` carrying the source table excerpt.
type Localized = { en: string; zh: string }

export type FactParameter = {
  label: Localized
  unit: string
  /** Display unit text; empty for dimensionless values. */
  unitLabel: Localized
  group: 'physical' | 'orbit'
}

export const FACT_PARAMETERS: Record<string, FactParameter> = {
  meanRadius: { label: { en: 'Mean radius', zh: '平均半径' }, unit: 'km', unitLabel: { en: 'km', zh: '千米' }, group: 'physical' },
  equatorialRadius: { label: { en: 'Equatorial radius', zh: '赤道半径' }, unit: 'km', unitLabel: { en: 'km', zh: '千米' }, group: 'physical' },
  // The semi-axes of a triaxial ellipsoid (BODYnnn_RADII of a NAIF text PCK): a along the body-fixed x axis
  // (0° E), b along y (90° E), c along the pole. Published only where the map draws on the ellipsoid.
  ellipsoidRadiusA: { label: { en: 'Ellipsoid radius a (largest equatorial, toward 0° E)', zh: '三轴椭球半径 a（最长赤道半轴，指向 0°E）' }, unit: 'km', unitLabel: { en: 'km', zh: '千米' }, group: 'physical' },
  ellipsoidRadiusB: { label: { en: 'Ellipsoid radius b (smaller equatorial, toward 90° E)', zh: '三轴椭球半径 b（较短赤道半轴，指向 90°E）' }, unit: 'km', unitLabel: { en: 'km', zh: '千米' }, group: 'physical' },
  ellipsoidRadiusC: { label: { en: 'Ellipsoid radius c (polar)', zh: '三轴椭球半径 c（极半轴）' }, unit: 'km', unitLabel: { en: 'km', zh: '千米' }, group: 'physical' },
  mass: { label: { en: 'Mass', zh: '质量' }, unit: 'kg', unitLabel: { en: 'kg', zh: '千克' }, group: 'physical' },
  gm: { label: { en: 'Gravitational parameter GM', zh: '引力参数 GM' }, unit: 'km^3/s^2', unitLabel: { en: 'km³/s²', zh: 'km³/s²' }, group: 'physical' },
  bulkDensity: { label: { en: 'Bulk density', zh: '平均密度' }, unit: 'g/cm^3', unitLabel: { en: 'g/cm³', zh: 'g/cm³' }, group: 'physical' },
  equatorialGravity: { label: { en: 'Equatorial gravity', zh: '赤道重力加速度' }, unit: 'm/s^2', unitLabel: { en: 'm/s²', zh: 'm/s²' }, group: 'physical' },
  escapeVelocity: { label: { en: 'Escape velocity', zh: '逃逸速度' }, unit: 'km/s', unitLabel: { en: 'km/s', zh: 'km/s' }, group: 'physical' },
  geometricAlbedo: { label: { en: 'Geometric albedo', zh: '几何反照率' }, unit: '1', unitLabel: { en: '', zh: '' }, group: 'physical' },
  siderealRotationPeriod: { label: { en: 'Sidereal rotation period', zh: '恒星自转周期' }, unit: 'd', unitLabel: { en: 'd', zh: '天' }, group: 'physical' },
  siderealOrbitPeriod: { label: { en: 'Sidereal orbital period', zh: '恒星轨道周期' }, unit: 'd', unitLabel: { en: 'd', zh: '天' }, group: 'orbit' },
  semiMajorAxis: { label: { en: 'Semi-major axis', zh: '半长轴' }, unit: 'au|km', unitLabel: { en: '', zh: '' }, group: 'orbit' },
  eccentricity: { label: { en: 'Eccentricity', zh: '偏心率' }, unit: '1', unitLabel: { en: '', zh: '' }, group: 'orbit' },
  inclination: { label: { en: 'Inclination', zh: '轨道倾角' }, unit: 'deg', unitLabel: { en: '°', zh: '°' }, group: 'orbit' },
}

export const FACT_ORDER = Object.keys(FACT_PARAMETERS)

export function factUnitLabel(name: string, attributes: Record<string, unknown> | undefined, language: 'en' | 'zh') {
  if (name === 'semiMajorAxis') return attributes?.semiMajorAxisUnit === 'km' ? (language === 'zh' ? '千米' : 'km') : 'au'
  return FACT_PARAMETERS[name]?.unitLabel[language] ?? ''
}

export function formatFactValue(value: number) {
  const magnitude = Math.abs(value)
  if (magnitude !== 0 && (magnitude >= 1e7 || magnitude < 1e-4)) return value.toExponential().replace('e+', 'e')
  return String(value)
}
