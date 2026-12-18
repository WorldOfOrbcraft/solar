# Sunlight on the 3D Explorer's globes

The Orbcraft globes in `TrajectoryCanvas3D` (planets and moons drawn as `PlanetObject`) take their light from the real
Sun and, where Solar has a credentialed orientation model, their pole and rotation from the IAU. Code:
`src/lib/observedAttitude.ts` (frames and arithmetic, no three.js), `src/lib/observedAttitudeModels.ts` (the pinned
PCK, loaded on demand) and `src/lib/observedLight.ts` (the per-draw update); tests in `tests/observed-light.test.ts`.

## Inputs

| Quantity | Source |
| --- | --- |
| Sun position | `sunPosition` / `liveSunPosition` props (Sun − reference body, from the same position resolver as the bodies), drawn by `toThree` |
| Body position | the body marker's scene position (body − reference body) |
| Epoch | the displayed UTC Julian day (`resources.surfaceEpoch`), to TDB seconds by `utcJulianDayToEt` |
| Pole and prime meridian | `src/data/pck00011.tpc`, NAIF text PCK, size and SHA-256 checked by `readPinnedPckData`, evaluated by `loadPckOrientation` (the same model as the surface map's day and night) |

The scene draws geometric positions at the epoch without light time or aberration; only the eclipse shadow
corrects them (below). The PCK's own
limitations apply (IAU text model, not binary PCK, Earth SOFA/IERS or high-precision lunar orientation; ±100 Julian
years around J2000; no stated physical uncertainty).

## Frames

- Solar positions are ECLIPJ2000 (`kernelPool.toEcliptic`, IAU 1976 obliquity), right-handed.
- Orbcraft's globe-local frame: X toward 90° E, Y north, Z toward 0° E. This is IAU body-fixed (x 0° E, y 90° E, z north)
  permuted cyclically, so a proper rotation.
- The scene draws ECLIPJ2000 (x, y, z) as three.js (x, z, −y): the rotation by −90° about +X, defined once in
  `src/lib/sceneFrame3d.ts` (`writeSceneFromEcliptic`, `sceneFromEcliptic`, `eclipticFromScene`). Every writer uses it:
  `toThree` and the live position upload in `TrajectoryCanvas3D`, the Sun, `trajectoryScene3d` (trails),
  `trailBatches3d`, `pointGeometry3d` (bulk and catalog points), Lagrange markers, the Saturn ring and the globes' turn.
  Ecliptic north is scene +Y (OrbitControls' up), and seen from ecliptic north the planets orbit counter-clockwise. The
  default camera stands on the scene's +Z side above the plane, so ecliptic +x is to the right and +y up the screen,
  as on the 2D map.

Until 2026-12-17 the scene drew (x, z, y), a reflection: the whole 3D view was the mirror image of the Solar System
(orbits clockwise from ecliptic north) and the globes were turned by a pole-and-Sun construction that kept the lit side
right but showed every other view reflected. With a proper scene map every link is a rotation, so a globe is turned by
their exact composition (`globeOrientation`: local → body-fixed → J2000 → ECLIPJ2000 → scene). Its pole, prime meridian,
subsolar point, spin sense and the view from any camera are the real body's, up to the PCK model.

## Saturn's ring and the gas giants

The annulus follows the normal and prime meridian of Saturn’s equatorial plane in
pck00011 at the selected epoch. While that orientation is unavailable it stays hidden.
The profile spans 74,658–136,780 km relative to a 60,268 km equatorial radius.
Orbcraft integrates the colours of the [Cassini ISS mosaic PIA11142](https://science.nasa.gov/photojournal/a-full-sweep-of-saturns-rings/)
(NASA/JPL/Space Science Institute) into 2,048 radial samples. The attenuation model
uses [NASA ring ranges](https://nssdc.gsfc.nasa.gov/planetary/factsheet/satringfact.html)
and [named gaps](https://planetarynames.wr.usgs.gov/Page/Rings?rings=saturn).
It approximates the brightness and mutual shadowing of rings and globe. The
photograph provides colour only. The optical depths are display parameters.
Unfocused gas giants keep their procedural renderers and follow the same pole.

For an observed giant the globe uses the PCK semiaxes. Each planetocentric direction
is intersected with that figure, preserving the OPAL latitude registration. The
same figure determines the limb, the pick ray intersection and surface normals.
## Moving shadows

The resolved Sun and visible body positions in the scene also supply shadow geometry.
`observedShadow.ts` converts each receiver-relative vector from AU into kilometres and
rotates the result to globe-local axes. The calculation uses the physical radii in the
catalogue, independent of marker size or the camera. Changing the selection, hiding a
caster or losing the Sun clears a stale shadow. A body without a resolved physical radius,
a position or a visible detailed marker cannot contribute. Distant bulk points are excluded.

Light time: the Sun and the receiver's shadow candidates (its satellites; for a satellite, its planet and the
planet's other satellites, the same set as the surface map's) are moved from their drawn state to their light-time
state, from the same resolver and solver as the map (`shadowLightTimeOffsets` in `src/lib/surfaceShadowSource.ts`,
`src/lib/shadowLightTime.ts`). The offsets are computed once per receiver and epoch and cached, so a camera drag adds
nothing; during playback one evaluation is about 0.1 ms for Earth and 0.3 ms for Jupiter. The globe records
`userData.observedEclipse.lightTime`: `'retarded'`, `'partial'` (some candidates or the Sun had no ephemeris state at
the emission instant and are drawn at their state at the epoch; listed in `instantaneous`) or `'instantaneous'` (no
resolver). The scene frames carry no velocities, so the 3D view never estimates one. Without the correction the Moon's
shadow on Earth is about 30 km off; with it the globe reads the map probe's visibility to 1e-14 (see
`docs/surface-shadow.md`).

Orbcraft uses the apparent area of two overlapping discs for direct solar light. The
four strongest possible foreground bodies are retained. Where several shadows coincide
the darkest one wins. A spherical occluder and a uniformly bright solar disc approximate
the penumbra. This display omits limb topography, refraction, limb darkening and shadows
from rings on other planets. Use a dedicated ephemeris for contact timings.

## What each globe gets

| Case | Photometry | Turn | `userData.observedLight` |
| --- | --- | --- | --- |
| measured image, Sun known, PCK model at the epoch | `solar` | IAU (exact: pole + prime meridian) | `attitude: 'iau'`, `subsolar` |
| measured image, Sun known, no PCK model (asteroids, unmodelled moons) | `solar` | none (north = ecliptic north) | `attitude: 'sun-only'`, `subsolar: null` |
| measured image, PCK still loading | `map` | none | `attitude: 'pending'` |
| measured image, no Sun position | `map` (evenly lit) | IAU (pole + prime meridian) if modelled | `reason: 'no-sun'` |
| no measured image (orbit marker) | `map` (evenly lit, never dark) | none; no PCK work | `reason: 'no-image'` |

The local preview includes `setPhotometry('solar')`. The shader computes the
Lambert response in linear colour, with an analytic normal plus relief gradients
and a night display floor of 0.002. It retains the current water level and relief
scale. A missing Sun position selects an evenly lit map. The archive may contain
shadows, colour enhancement or radar contrast independent of this lighting.

## Earth's air and sea glint (Orbcraft 0.28.0)

Earth's globe calls `setAtmosphere()` with Orbcraft's default clear-sky coefficients (Rayleigh and one Mie layer,
Bruneton & Neyret 2008; single scattering, no ozone, no multiple scattering). In solar photometry this gives a lit limb,
sunlight reddened toward the terminator and aerial perspective over the ground; an evenly lit marker globe is unchanged.
No other body gets air until sourced coefficients exist. Each colour level the loader puts on the globe is paired with
the pack's water mask of exactly the same width (NASA Blue Marble land/water; `observedSurfaceLoader.pairWater`), which
drives a GGX glint with the Cox–Munk width for 7 m/s wind; a mask of another level is removed at once, and nothing is
attached when the measured first level has transparent pixels or the read fails.

### Eclipses (Orbcraft 0.29.0)

Since 0.29.0 the eclipse field that `observedShadow` passes to `setEclipse` also dims the air: each single-scattering
sample is weighted by the fraction of the solar disc visible there (the same disc-overlap function as the ground), so
the umbra and penumbra fall on the ground, the aerial perspective over it and the skylight outside the limb. The air
stays on through every eclipse; with 0.28.0 it lit the April 2024 umbra centre to 0.62 of the uneclipsed value, and
`observedShadow` had to suspend it while a shadow could fall on the globe. The browser check
(`tests/observed-light-render.mjs`, NASA GSFC central line at 2024-04-08 18:54 UT, 92°17.6′ W 35°39.2′ N) now reads a
centre ratio of 0 with the air on (limit 0.18); the October 2023 annular centre reads 0.335. Limitation (Orbcraft): the
local visibility is applied per sample, light scattered into the umbra from outside the shadow cone is not modelled
(Orbcraft 0.30 models it for multiple scattering only; see "Options evaluated and not adopted").

### Tone mapping (Orbcraft 0.29.0, per object since 0.30.0)

Sunlit globes and Saturn's rings use Orbcraft's shoulder curve (Orbcraft `docs/render-0290.md` §2): a pixel whose
largest linear channel is at most 0.76 leaves unchanged, brighter ones are compressed toward 1 with PBR Neutral's
shoulder (C¹ at the knee) instead of clipping. Three's own operators were rejected in 0.28: Khronos PBR Neutral's toe
counted 19% of Titan's disc near-black and hid the marker colour in the Venus and Mercury polar gaps
(`tests/observed-3d-render.mjs`); ACES darkens the dark end further. Since 0.30 the curve is set per object
(Orbcraft `docs/render-0300.md` §4): the renderer has no tone mapping, `observedLight` calls
`globe.setToneMapping(SHOULDER_TONE_MAPPING)` on a globe in solar photometry (surface and air shell) and `null` on an
evenly lit one (`map` photometry: no Sun or no image), and the rings take `rings.setToneMapping(SHOULDER_TONE_MAPPING)`.
Markers, trails, points, the ecliptic guides and the Sun's glow keep their colours exactly without opting out; 0.29 put
the curve on the renderer and set `toneMapped: false` on each of them. Drawing the same frame both ways in one page
(`.local/up0300/tone-ab.mjs`, not committed: Earth at 30° and 140° phase, Saturn with its rings at 40°, the inner
system): SwiftShader is identical pixel for pixel; on an RTX 5070 Ti the rings are identical and at most 590 pixels
(0.074%) differ by one level (one by four), all below the knee, from D3D compiling the two shader variants. Before/after
captures of both browser checks are identical. In 0.29 the curve was measured as follows (`.local/up0290/probe.mjs`):
Titan at 5° phase and Mercury at 40° phase are identical with and without it (Titan near-black 4.02% both ways); Earth
at 30° and 90° phase changes on at most 0.014% of the disc; at 140° phase the forward-scattering limb that clipped on
0.063% of the disc no longer clips (0.089% of the disc changed, up to 63 levels).

### Options evaluated and not adopted

`EARTH_ATMOSPHERE_FULL` (multiple scattering and ozone, Orbcraft 0.29) matters most for the twilight sky seen from the
ground, which Solar does not draw; seen from space at 90° phase it changed 54% of the disc by up to 33 levels with a
violet cast over the measured image, which no observation here validates yet. Since 0.30 its table can be built in a
Worker (`setAtmosphere(air, {background: true})`): on an RTX 5070 Ti, with a fresh table drawn every frame, the
longest frame interval is 184–187 ms when the table is built on the main thread and 17 ms (the idle frame) in the
Worker, ready after 160–165 ms (`.local/up0300/probe.mjs`). Solar keeps single scattering, so it builds no such table.

The 0.30 eclipse skylight (`eclipseTransport`: the umbra keeps the higher scattering orders from the lit air around
it) only acts on multiple scattering. Switching multiple scattering on only while a caster is in the eclipse field
was measured in the April 2024 frame of the browser check: the umbra brightens by at most 0.6 levels on average over
multiple scattering without the skylight (blue 11.7 to 12.3, red and green unchanged within 0.4), while 98% of the lit
disc changes by up to 30 levels against the single-scattering air, so Earth's whole disc would change colour whenever
a shadow can fall on it; the draw takes 1.6 ms instead of 0.9 ms. The centre ratio is 0.004 with it (limit 0.18), so
the check would pass. Not adopted until Solar adopts multiple scattering for every frame.
Impact fireball point lights (now also on clouds, air and rings), radiative cooling, log field display, tidal shapes
and two-ended tears have no Solar subject (no impacts, fields or fluid tidal figures; Solar's globes take measured PCK
axes).

Seen from space, the haze lowers the contrast of dark land and thin cloud (tropical islands and thin cirrus fade into
blue), as single scattering predicts for the full air column. Before/after captures at 30°, 90° and 140° phase on an
RTX 5070 Ti are reproduced by `.local/up0280/earth-shots.mjs` (not committed); phones and integrated GPUs were not timed.

## Mesh resolution

A globe's sphere starts at its quality tier's segments (auto 16, balanced 32, max 64) and doubles while its on-screen
radius r (device pixels) needs more for a silhouette within half a pixel of a circle (N ≥ π√r), up to 128 / 256 / 384.
It drops only once the globe has shrunk to half of the threshold, so a zoom rebuilds the sphere about once per doubling
of size, never per frame; off-screen globes keep their mesh. Markers and small globes stay at the tier count. The
observed texture cache and reader are untouched.

## Retest

```bash
rtk proxy node --experimental-strip-types --test tests/observed-light.test.ts tests/handedness-3d.test.ts
rtk proxy node tests/observed-light-render.mjs --hardware
rtk proxy node tests/handedness-3d-render.mjs --hardware
rtk proxy node tests/observed-3d-render.mjs --hardware
```

`tests/handedness-3d.test.ts` checks the scene map (determinant +1, inverse, north up), that every buffer writer
matches it and draws Earth's real prograde motion counter-clockwise about +Y, the default camera against the 2D map,
re-projection and ray picking, the globes' turn against the frame composition and their prograde spin for Earth, Mars,
Jupiter and Saturn, and the ring normal against Saturn's pole from its right ascension and declination.
`tests/handedness-3d-render.mjs` checks the same in the real canvas: marker positions, Earth's track over a year on screen,
the ring and Saturn's globe on the pole computed in Node, and Mars seen from above its north pole, where the rendered
pixels at each projected (longitude, latitude) correlate with the measured image's own pixels there (and not with its
mirror) and east longitude turns counter-clockwise.

The browser check writes PNGs and `results.json` under `.local/observed-light/runs/<stamp>/`: close-up Mars, a
controlled 90°-phase view (lit/unlit ratio per pixel, so albedo does not count), a turned camera, the epoch +6 h and
+12 h, no Sun, an Earth marker, Jupiter's observed map, a phone viewport, and a micro-benchmark of the per-draw update. The eclipse fixture also checks a total and an annular eclipse with the offline JPL kernels and a control frame without the Moon.
