import { label } from '../../src/content/solarWorld.ts'

const nasa = 'https://science.nasa.gov/'
export const historySources = {
  'apollo-11': ['NASA Apollo 11 Mission Overview', 'https://www.nasa.gov/missions/apollo/apollo-11/apollo-11-mission-overview/'],
  'apollo-pad': ['NASA Apollo by the Numbers · Apollo 11 launch data', 'https://www.nasa.gov/wp-content/uploads/2023/04/sp-4029.pdf#page=276'],
  'apollo-site': ['NASA NSSDC Apollo 11 · Landing site', 'https://nssdc.gsfc.nasa.gov/planetary/lunar/apollo11info.html'],
  'apollo-reconstruction': ['NASA · Reconstruction of the Apollo 11 Moon Landing Final Descent Trajectory', 'https://ntrs.nasa.gov/citations/20220007267'],
  'cassini-huygens': ['NASA Cassini mission timeline', `${nasa}mission/cassini/the-journey/timeline/`],
  'cassini-orbit': ['NASA NSSDC Huygens mission chronology', `${nasa}mission/cassini-huygens/`],
  'huygens-descent-spk': ['ESA Huygens reconstructed descent kernel', 'https://spiftp.esac.esa.int/data/SPICE/HUYGENS/kernels/spk/HUYGENS_DESCENT_V03.BSP'],
  'juno': ['NASA Juno Orbits · UTC dates', `${nasa}mission/juno/juno-orbits/`],
  'messenger': ['NASA MESSENGER mission chronology', `${nasa}mission/messenger/`],
  'new-horizons': ['NASA New Horizons mission chronology', `${nasa}mission/new-horizons/`],
  'voyager1': ['NASA Voyager 1 mission chronology', `${nasa}mission/voyager/voyager-1/`],
  'voyager2': ['NASA Voyager 2 mission chronology', `${nasa}mission/voyager/voyager-2/`],
  'dawn': ['NASA Dawn toolkit · Quick Facts', `${nasa}mission/dawn/toolkit/quick-facts/`],
  'ceres-discovery': ['NASA History of Near-Earth Objects Research · Ceres', 'https://www.nasa.gov/wp-content/uploads/2025/07/a-history-of-near-earth-object-research-sp-4235.pdf#page=25'],
  'pluto-discovery': ['NASA NSSDC Pluto Fact Sheet · Discovery', 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/plutofact.html'],
  'arrokoth-discovery': ['NASA Arrokoth overview · Discovery', `${nasa}solar-system/kuiper-belt/arrokoth-2014-mu69/`],
}

// id, localized name, source, spacecraft id(s). Existing scene spacecraft reuse their IDs.
export const missions = [
  ['apollo-11', label('Apollo 11', '阿波罗 11 号'), 'apollo-11', ['eagle']],
  ['voyager1', label('Voyager 1', '旅行者 1 号'), 'voyager1', ['voyager1']],
  ['voyager2', label('Voyager 2', '旅行者 2 号'), 'voyager2', ['voyager2']],
  ['cassini-huygens', label('Cassini–Huygens', '卡西尼－惠更斯'), 'cassini-huygens', ['cassini', 'huygens']],
  ['dawn', label('Dawn', '黎明号'), 'dawn', ['dawn']],
  ['messenger', label('MESSENGER', '信使号'), 'messenger', ['messenger']],
  ['new-horizons', label('New Horizons', '新视野号'), 'new-horizons', ['newhorizons']],
  ['juno', label('Juno', '朱诺号'), 'juno', ['juno']],
]

// id, day, kind, title, target, mission, spacecraft, source override.
export const milestones = [
  ['ceres-discovery', '1801-01-01', 'discovery', label('Piazzi discovers Ceres', '皮亚齐发现谷神星'), 'ceres', null, 'piazzi'],
  ['pluto-discovery', '1930-02-18', 'discovery', label('Tombaugh discovers Pluto', '汤博发现冥王星'), 'pluto', null, 'tombaugh'],
  ['apollo-launch', '1969-07-16', 'launch', label('Apollo 11 launches from Earth', '阿波罗 11 号从地球发射'), 'earth', 'apollo-11', 'eagle'],
  ['apollo-landing', '1969-07-20', 'landing', label('Eagle lands on the Moon', '鹰号登月舱在月球着陆'), 'moon', 'apollo-11', 'eagle', 'apollo-site'],
  ['voyager1-jupiter', '1979-03-05', 'flyby', label('Voyager 1 flies by Jupiter', '旅行者 1 号飞掠木星'), 'jupiter', 'voyager1', 'voyager1'],
  ['voyager2-jupiter', '1979-07-09', 'flyby', label('Voyager 2 flies by Jupiter', '旅行者 2 号飞掠木星'), 'jupiter', 'voyager2', 'voyager2'],
  ['voyager1-saturn', '1980-11-12', 'flyby', label('Voyager 1 flies by Saturn', '旅行者 1 号飞掠土星'), 'saturn', 'voyager1', 'voyager1'],
  ['voyager2-saturn', '1981-08-26', 'flyby', label('Voyager 2 flies by Saturn', '旅行者 2 号飞掠土星'), 'saturn', 'voyager2', 'voyager2'],
  ['voyager2-uranus', '1986-01-24', 'flyby', label('Voyager 2 flies by Uranus', '旅行者 2 号飞掠天王星'), 'uranus', 'voyager2', 'voyager2'],
  ['voyager2-neptune', '1989-08-25', 'flyby', label('Voyager 2 flies by Neptune', '旅行者 2 号飞掠海王星'), 'neptune', 'voyager2', 'voyager2'],
  ['cassini-saturn', '2004-07-01', 'arrival', label('Cassini enters Saturn orbit', '卡西尼号进入土星轨道'), 'saturn', 'cassini-huygens', 'cassini', 'cassini-orbit'],
  ['huygens-titan', '2005-01-14', 'landing', label('Huygens lands on Titan', '惠更斯号在土卫六着陆'), 'titan', 'cassini-huygens', 'huygens'],
  ['messenger-mercury', '2011-03-18', 'arrival', label('MESSENGER enters Mercury orbit', '信使号进入水星轨道'), 'mercury', 'messenger', 'messenger'],
  ['dawn-vesta', '2011-07-16', 'arrival', label('Dawn enters Vesta orbit', '黎明号进入灶神星轨道'), 'asteroid:4', 'dawn', 'dawn'],
  ['arrokoth-discovery', '2014-06-26', 'discovery', label('The New Horizons team discovers Arrokoth', '新视野号团队发现天涯海角星'), 'asteroid:486958', null, 'new-horizons-team'],
  ['dawn-ceres', '2015-03-06', 'arrival', label('Dawn enters Ceres orbit', '黎明号进入谷神星轨道'), 'ceres', 'dawn', 'dawn'],
  ['new-horizons-pluto', '2015-07-14', 'flyby', label('New Horizons flies by Pluto', '新视野号飞掠冥王星'), 'pluto', 'new-horizons', 'newhorizons'],
  ['juno-jupiter', '2016-07-05', 'arrival', label('Juno enters Jupiter orbit', '朱诺号进入木星轨道'), 'jupiter', 'juno', 'juno'],
  ['new-horizons-arrokoth', '2019-01-01', 'flyby', label('New Horizons flies by Arrokoth', '新视野号飞掠天涯海角星'), 'asteroid:486958', 'new-horizons', 'newhorizons'],
]

export const addedEntities = [
  ['eagle', 'spacecraft', label('Eagle lunar module', '鹰号登月舱'), 'apollo-11'],
  ['huygens', 'spacecraft', label('Huygens probe', '惠更斯号探测器'), 'cassini-huygens', -150],
  ['dawn', 'spacecraft', label('Dawn spacecraft', '黎明号探测器'), 'dawn', -203],
  ['piazzi', 'discoverer', label('Giuseppe Piazzi', '朱塞佩·皮亚齐'), 'ceres-discovery'],
  ['tombaugh', 'discoverer', label('Clyde Tombaugh', '克莱德·汤博'), 'pluto-discovery'],
  ['new-horizons-team', 'discoverer', label('New Horizons discovery team', '新视野号发现团队'), 'arrokoth-discovery'],
]

export const apolloSites = [
  { id: 'pad-39a', frame: 'earth', name: label('Launch Complex 39A', '39A 发射台'), position: [-80.604133, 28.608422], source: 'apollo-pad' },
  { id: 'tranquility-base', frame: 'moon', name: label('Tranquility Base', '静海基地'), position: [23.47, 0.67], source: 'apollo-site' },
]
