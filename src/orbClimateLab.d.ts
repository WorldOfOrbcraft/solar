// Types for the standalone Orbcraft climate lab bundle (src/orbClimateLab.js).
// The bundle is a side-effect module that installs window.openOrbClimateLab.
export type OrbClimateLabScenario = 'earth' | 'titan' | 'airless' | 'lava' | 'huronian' | 'cryogenian' | 'gas' | 'ice' | 'star'

export type OrbClimateLabOptions = {
  scenario?: OrbClimateLabScenario
  host?: string
}

declare global {
  interface Window {
    openOrbClimateLab?: (options?: OrbClimateLabOptions) => unknown
  }
}
