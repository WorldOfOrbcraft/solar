// How far the surface map's triaxial night and scale bar stand from the sphere it drew before, and what
// triaxialDistortion and groundFrame would add, for Mimas and Miranda with the pack's cited radii and the Sun
// directions the map showed (subsolar.jsonl). Usage: node triaxial-eval.mjs <subsolar.jsonl>
import { readFileSync } from 'node:fs'
import { geoEquirectangular, geoOrthographic, geoDistance } from 'd3-geo'
import { distortion, groundFrame, localFrame, nightHemisphere, scaleBar, triaxialDistortion, triaxialEllipsoid } from '@dajiaohuang/orbcraft/guides'
const pack = JSON.parse(readFileSync('public/packs/solar.json', 'utf8'))
const suns = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(line => JSON.parse(line))
const deg = 180 / Math.PI
for (const id of ['naif:601', 'naif:705']) {
  const entity = pack.entities.find(e => e.id === id), at = entity.attributes
  const feature = pack.entities.find(e => e.places?.[0]?.frame === id)
  const centre = feature.places[0].position
  const body = triaxialEllipsoid({ a: at.ellipsoidRadiusA * 1000, b: at.ellipsoidRadiusB * 1000, c: at.ellipsoidRadiusC * 1000, latitude: at.gazetteerLatitude })
  const R = at.meanRadius * 1000
  console.log(`${entity.name.en}: a b c ${at.ellipsoidRadiusA} ${at.ellipsoidRadiusB} ${at.ellipsoidRadiusC} km, ${at.gazetteerLatitude}, mean radius ${at.meanRadius} km, centre ${centre}`)
  for (const sun of suns.filter(s => s.body === id)) {
    const s = [Number(sun.lon), Number(sun.lat)]
    const ring = nightHemisphere(s, { body }).coordinates[0]
    // The sphere's terminator lies 90° from the Sun's direction; the triaxial edge's distance from it, per vertex.
    let worst = 0
    for (const v of ring) worst = Math.max(worst, Math.abs(geoDistance(v, s) * deg - 90))
    console.log(`  jd ${sun.jd}: Sun ${s.map(x => x.toFixed(3))}; night edge off the sphere's terminator by up to ${worst.toFixed(3)}° (${(worst / deg * R / 1000).toFixed(2)} km on the mean sphere)`)
  }
  for (const [name, projection] of [['equirectangular', geoEquirectangular().scale(100).translate([0, 0])], ['orthographic', geoOrthographic().scale(100).rotate([-centre[0], -centre[1]]).translate([0, 0])]]) {
    const sphere = scaleBar(projection, centre, R, { maxPixels: 110 }), tri = scaleBar(projection, centre, body, { maxPixels: 110 })
    const triNorth = scaleBar(projection, centre, body, { maxPixels: 110, direction: 'north' })
    console.log(`  ${name} at ${feature.name.en}: sphere ${(sphere.metresPerPixel / 1000).toFixed(4)} km/px; triaxial east ${(tri.metresPerPixel / 1000).toFixed(4)} km/px (${((tri.metresPerPixel / sphere.metresPerPixel - 1) * 100).toFixed(2)}%), north ${(triNorth.metresPerPixel / 1000).toFixed(4)} km/px, isotropic ${tri.isotropic}`)
    // Tissot's indicatrix of the map of the body at the nominal scale of the mean radius, against the sphere's.
    let worstShape = 0, worstArea = 0, worstAt = null
    for (let lat = -80; lat <= 80; lat += 10) for (let lon = -170; lon <= 180; lon += 10) {
      if (name === 'orthographic' && geoDistance([lon, lat], centre) > 80 / deg) continue
      const d = triaxialDistortion(projection, [lon, lat], body, R), d0 = distortion(projection, [lon, lat])
      if (!d || !d0) continue
      const shape = Math.abs(d.angularDistortion - d0.angularDistortion), area = Math.abs(d.areaScale / d0.areaScale - 1)
      if (shape > worstShape) { worstShape = shape; worstAt = [lon, lat] }
      worstArea = Math.max(worstArea, area)
    }
    const g = groundFrame(projection, centre, body), l = localFrame(projection, centre)
    console.log(`  ${name}: triaxialDistortion against distortion over a 10° grid: angular distortion up to ${worstShape.toFixed(3)}° apart (at ${worstAt}), area scale up to ${(worstArea * 100).toFixed(2)}% apart; groundFrame at the centre east ${g.east.map(x => (x * 1000).toFixed(4))} north ${g.north.map(x => (x * 1000).toFixed(4))} px/km against the sphere's ${l.east.map(x => (x / R * 1000).toFixed(4))} / ${l.north.map(x => (x / R * 1000).toFixed(4))}`)
  }
}
