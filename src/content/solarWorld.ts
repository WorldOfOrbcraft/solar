import { coreProfile, createRegistry, defineWorld, earthTimeSystem, extendRegistry, type ContentProfile, type WorldFrame } from '@dajiaohuang/orbcraft/content'

export const label = (en: string, zh: string) => ({ en, zh })

export const solarProfile: ContentProfile = {
  id: 'solar', label: label('Solar System', '太阳系'),
  entityTypes: [
    { id: 'celestial-body', label: label('Celestial body', '天体') },
    { id: 'star', extends: 'celestial-body', label: label('Star', '恒星') },
    { id: 'planet', extends: 'celestial-body', label: label('Planet', '行星') },
    { id: 'moon', extends: 'celestial-body', label: label('Moon', '卫星') },
    { id: 'dwarf-planet', extends: 'celestial-body', label: label('Dwarf planet', '矮行星') },
    { id: 'small-body', extends: 'celestial-body', label: label('Small body', '小天体') },
    { id: 'asteroid', extends: 'small-body', label: label('Asteroid', '小行星') },
    { id: 'comet', extends: 'small-body', label: label('Comet', '彗星') },
    { id: 'spacecraft', extends: 'object', label: label('Spacecraft', '航天器') },
    { id: 'mission', label: label('Mission', '探测任务') },
    { id: 'feature', extends: 'place', label: label('Surface feature or site', '地表地貌或地点') },
    { id: 'discoverer', label: label('Discoverer', '发现者') },
  ],
  relationTypes: [
    { id: 'orbits', label: label('Orbits', '环绕'), inverse: { id: 'orbited-by', label: label('Orbited by', '环绕天体') }, from: ['celestial-body'], to: ['celestial-body'] },
    { id: 'discovered-by', label: label('Discovered by', '发现者'), inverse: { id: 'discovered', label: label('Discovered', '发现的天体') }, from: ['celestial-body'], to: ['discoverer'] },
    { id: 'visited-by', label: label('Visited by', '探访任务或航天器'), inverse: { id: 'visited', label: label('Visited', '探访的天体') }, from: ['celestial-body'], to: ['spacecraft', 'mission'] },
    { id: 'carries-out', label: label('Carries out', '执行任务'), inverse: { id: 'flown-by', label: label('Flown by', '执行航天器') }, from: ['spacecraft'], to: ['mission'] },
  ],
  eventKinds: [
    { id: 'discovery', label: label('Discovery', '发现') },
    { id: 'launch', label: label('Launch', '发射') },
    { id: 'arrival', label: label('Orbit insertion', '进入轨道') },
    { id: 'flyby', label: label('Flyby', '飞掠') },
    { id: 'landing', label: label('Landing', '着陆') },
  ],
}

export const solarRegistry = extendRegistry(createRegistry([coreProfile]), solarProfile)

export function defineSolarWorld(frames: WorldFrame[]) {
  return {
    ...defineWorld({
      id: 'solar', title: label('Solar System', '太阳系'), nature: 'earth', primaryFrame: 'earth',
      time: earthTimeSystem, frames, profiles: [coreProfile],
    }),
    registry: solarRegistry,
  }
}
