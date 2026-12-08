import { label } from '../../src/content/solarWorld.ts'

const naif = 'https://naif.jpl.nasa.gov/pub/naif/'
const newHorizons = 'pds/data/nh-j_p_ss-spice-6-v1.0/nhsp_1000/data/spk/'
const cassini = 'pds/data/co-s_j_e_v-spice-6-v1.0/cosp_1000/data/spk/'
const messenger = 'pds/data/mess-e_v_h-spice-6-v1.0/messsp_1000/data/spk/'
const dawn = 'pds/data/dawn-m_a-spice-6-v1.0/dawnsp_1000/data/spk/'
const voyager = 'VOYAGER/kernels/spk/'

const centers = {
  1: label('Mercury system barycenter', '水星系统质心'),
  5: label('Jupiter system barycenter', '木星系统质心'),
  6: label('Saturn system barycenter', '土星系统质心'),
  7: label('Uranus system barycenter', '天王星系统质心'),
  8: label('Neptune system barycenter', '海王星系统质心'),
  9: label('Pluto system barycenter', '冥王星系统质心'),
  2000001: label('Ceres center', '谷神星体心'),
  2000004: label('Vesta center', '灶神星体心'),
  2486958: label('Arrokoth center in the New Horizons solution', '新视野号解算使用的天涯海角星体心'),
}

const encounter = label('Archived Voyager encounter trajectory', '旅行者号归档飞掠轨道')
const reconstructed = label('Reconstructed spacecraft trajectory', '航天器重建轨道')

// Whole original kernel SHA-256 and contiguous descriptor windows for the specified
// target, center and SPICE frame 1 (J2000). Mixed-center windows stay distinct.
// The same milestone ID binds each admitted window to a published historical date.
const descriptors = [
  ['voyager1-jupiter', 'voyager1', -31, 5, voyager + 'vgr1_jup230.bsp', 325632,
    'e1ea3f72f19b15508bc45979771a36a97d02f33056b76867d444304cb82205c9', -660052800, -656078400, encounter],
  ['voyager1-saturn', 'voyager1', -31, 6, voyager + 'vgr1_sat337.bsp', 749568,
    'f451f9f095bc4ad175cde701367cbf1ccc061dd706ad0008cda75fd939d94efa', -607052990.3429815, -603201600, encounter],
  ['voyager2-jupiter', 'voyager2', -32, 5, voyager + 'vgr2_jup230.bsp', 330752,
    '9c00be3c83915f6c1fd8448d9266420e3c462e9d78e4c32b17145dac81529d5a', -649364400, -645364800, encounter],
  ['voyager2-saturn', 'voyager2', -32, 6, voyager + 'vgr2_sat337.bsp', 494592,
    '1d15debf7bdc6c6ba4c0462b5f4f6af85ddf9948735f434792a1c41418bb39a8', -583632001.0575235, -576763200, encounter],
  ['voyager2-uranus', 'voyager2', -32, 7, voyager + 'vgr2.ura182.bsp', 1064960,
    '22d012ab426273ffb22710238cfe4f7d0c63850225cc9e46b1f5aa40308cd880', -443273772.526956, -438004800, encounter],
  ['voyager2-neptune', 'voyager2', -32, 8, voyager + 'vgr2_nep097.bsp', 1469440,
    '1aee50e5e4a5253c660d06f7359eb4dac2fe4a5dab5fdc821d2b868469bdc473', -331475555.73652345, -323481600, encounter],
  ['cassini-saturn', 'cassini', -82, 6, cassini + '041014R_SCPSE_01066_04199.bsp', 38464512,
    '2447d3ae4fb4ae19ef169b86a8515b84ce3aedf12abcb6c29c3a41a93cdf071d', 132280683.14406262, 143337600, reconstructed],
  ['messenger-mercury', 'messenger', -236, 1, messenger + 'msgr_040803_150430_150430_od431sc_2.bsp', 684620800,
    '2f0b08f3d45ec21f11ccc2286d538d714367c04710bdf391d5c48909d5f22125', 353460036.10088533, 483694029.35148823,
    label('Final MESSENGER mission reference trajectory', '信使号最终任务参考轨道')],
  ['dawn-vesta', 'dawn', -203, 2000004, dawn + 'dawn_ssd_110713_120725_v01.bsp', 98311168,
    '284d72235755ba4e4d14d91b4493fba3dc527453b105eb3a48a426f9d6a8dbe4', 363796200, 365130000, reconstructed],
  ['dawn-ceres', 'dawn', -203, 2000001, 'DAWN/kernels/spk/dawn_rec_141230-150509_150603_v1.bsp', 114799616,
    '297b252ecd4ec28853ba825e2584278e14d443da215db9df1d72c311ab0d6da5', 473169600, 484401600, reconstructed],
  ['new-horizons-pluto', 'newhorizons', -98, 9, newHorizons + 'nh_recon_pluto_od122_v01.bsp', 1724416,
    '9c4186d6e444a55ebad769569ebe3640fc8bf5e1eb3f1766c249ae0379ecc434', 471287597.5677329, 496606425, reconstructed],
  ['juno-jupiter', 'juno', -61, 5, 'JUNO/kernels/spk/spk_rec_160522_160729_160909.bsp', 587776,
    'ceadd18bb1a4c82971d2478c63e108e7cb5546097d7e230d7501e8d61f964f92', 517190400, 523098300, reconstructed],
  ['new-horizons-arrokoth', 'newhorizons', -98, 2486958, newHorizons + 'nh_recon_arrokoth_od147_v01.bsp', 4668416,
    '3595162b808bfd7e98c9871c538de98b660b905d5ec341191e09c16e59e12ce0', 592665053.3896276, 603453220.1851087, reconstructed],
]

// Reviewed timeline events (scripts/lib/solar-content.json) whose UTC date lies inside the
// same continuous descriptor window. The exporter asserts coverage for each.
const laterEvents = {
  'cassini-saturn': ['cassini-phoebe'],
  'messenger-mercury': ['messenger-impact'],
}

export const missionEphemerides = descriptors.map(([id, actor, target, center, path, bytes, sha256, startEt, endEt, solution]) => ({
  id, actor, target, center, centerName: centers[center], axes: 'J2000', url: naif + path,
  bytes, sha256, startEt, endEt, solution, eventIds: [id, ...(laterEvents[id] ?? [])],
}))
