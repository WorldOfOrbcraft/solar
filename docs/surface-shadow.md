# Eclipse shadows on the surface map

With **Show day, night and eclipse shadows** on, the 2D surface map (`src/features/reference/SurfaceMap.tsx`) draws the
geometric umbra, antumbra and penumbra that other bodies cast on the mapped body at the simulation's UTC instant, and
a probe reads how much of the solar disc is uncovered at any point. Nothing is loaded or computed while the switch is
off, and no pixel is touched unless some body can shade the mapped body at that instant.

| Part | File |
| --- | --- |
| Geometry, probe, raster (pure, Node-testable) | `src/lib/surfaceShadow.ts` |
| States from the ephemerides, light time, candidates | `src/lib/surfaceShadowSource.ts` |
| Clock, registry and PCK wiring (React hook) | `src/lib/surfaceShadowState.ts` |
| Canvas layer, probe line, notice (EN/ZH) | `src/features/reference/SurfaceShadow.tsx` |
| Node checks against the JPL kernel | `tests/surface-shadow.test.ts` |

## Same sources as the 3D globes

- **States**: Solar's position resolver (`createBodyPositionResolver`), accepted only when a body's state at the
  instant is a JPL SPK state (`kernelCoverage(...).model === 'jpl-spk'`) or, in the segmented Web build, a segment of
  Solar's verified fit (not a two-body forecast). Schematic or catalogue orbits never draw a shadow.
- **Attitude**: the pinned `pck00011` IAU rotation model through `observedAttitudeModels` (the 3D globes' loader).
  ECLIPJ2000 → J2000 equatorial (`eclipticToEquatorial`) → body-fixed, as `subsolar.ts`.
- **Radii**: `observedGlobeRadius` (Solar's table, else the Orbcraft catalogue), the 3D markers' `physicalRadiusKm`.
- **Shadow model**: Orbcraft's `createEclipseField` and `eclipseVisibility` (`@dajiaohuang/orbcraft/gpu/planet-discs`),
  the same pair as the globe shader. At most four casters per instant (`ECLIPSE_CAPACITY`); more are reported.
- **Contact kind** (none, partial, annular, total) at a point: Solar's `sphericalOccultation`
  (`docs/occultation-geometry.md`).
- **Ground points**: Orbcraft's `triaxialEllipsoid` in the map's own convention: Earth on WGS 84 with geodetic
  latitude (the surface pack's datum), a body with a cited triaxial ellipsoid on that ellipsoid, others on the sphere of
  the cited mean radius.
- **Pixels**: the map's own `projection.invert`, clipped to its outline, as the measured image layer.

Candidates are the mapped body's satellites and, for a satellite, its planet and sibling satellites (so the Moon's map
shows Earth's shadow in a lunar eclipse, Jupiter's shows the Galilean shadows). Transits of inner planets are left out.
A candidate without an ephemeris state at the instant is named in the notice with an explicit **Load their
ephemerides** action (non-segmented build); an empty map is never presented as "no eclipse" when a caster is missing.

## Light time

The Sun and each caster are taken at their retarded states: where they were when the light that reaches the mapped
body's centre at `t` left or passed them, the body itself at `t`. The solver is Solar's `receptionLightTime`
(`src/engine/ephemeris/receptionLightTime.ts`, centre-to-centre Newtonian, converged to 1 µs), wrapped for both views by
`src/lib/shadowLightTime.ts`; `shadowStatesAt` in `surfaceShadowSource.ts` produces the states the map and the 3D globes
both draw. A caster whose state at the emission instant is not itself an ephemeris state (a kernel or segment that
starts inside the light time) is listed as missing on the map, never extrapolated. This is what moves the measured
axis onto the published central line:

| Instant (UTC) | NASA GSFC central line | Axis, light time | Offset | Instantaneous geometry |
| --- | --- | --- | --- | --- |
| 2024-04-08 18:54 (total) | 35°39.2′N, 92°17.6′W | 35.650°N, 92.227°W | 6.05 km | 31.34 km |
| 2023-10-14 17:30 (annular) | 18°41.8′N, 89°03.4′W | 18.702°N, 88.989°W | 7.19 km | 33.39 km |

Offsets are WGS 84 geodesic distances from `shadowAxisPoint` (where the Sun–caster line meets the map's surface) to
NASA's tabulated point, with `de440s-2000-01-01-2051-01-01.bsp` and Solar's radii (Moon 1737.4 km). The remaining
6–7 km is within what `pck00011`'s IAU Earth model (no nutation, no UT1) and the instantaneous-SPK approach account
for; it is not a bound on other bodies or epochs. The 3D globes (`src/lib/observedShadow.ts`) now take the same
light-time states, so their shadow lands where the map's does (see *Both views* below).

Probe at NASA's points: 2024 reads **total**, solar disc 0 % visible (Moon 16.86′ vs Sun 15.96′); 2023 reads
**annular**, 9.34 % visible (= 1 − (15.26′/16.03′)²). One day later (2023-10-15 17:30) no field is built, the layer is
not drawn and the probe reads 100 %. On the Moon's map the 2025-03-14 06:58 lunar eclipse reads total at the
sub-solar point. The penumbra's first and last contact on 2024-04-08 fall between 15:30–15:45 and 20:45–21:00 UTC in
a 15-minute scan (NASA P1 15:42, P4 20:52).

## Both views

`tests/shadow-consistency.test.ts` runs the real `observedShadow.ts` on markers placed as `TrajectoryCanvas3D` places
them (states at `t`, scene frame, globe turned by the PCK) and compares the globe's visibility with the map probe's
along a 6° line across each track, with the offline kernel (barycentric) and the same instants:

| Instant | Axis offset from NASA: instantaneous → fixed two iterations → shared solver | 3D vs 2D visibility, light time | without |
| --- | --- | --- | --- |
| 2024-04-08 18:54 | 31.34 → 6.05 → 6.05 km | max \|Δ\| 3e-15 | 0.004 |
| 2023-10-14 17:30 | 33.39 → 7.19 → 7.19 km | max \|Δ\| 9e-16 | 0.005 |

2023-10-15 17:30: no field in either view. Light time: Sun 499.76 s and 497.76 s, Moon 1.200 s and 1.325 s; the Moon
moves 34–38 km (heliocentric) in that time. Solar's resolver is heliocentric, so the Sun's own offset is zero there
(the Sun's ~13 m/s about the barycentre over 500 s, about 6.5 km at 1 AU, is not modelled; metres on the ground). The
solver needs 2 ephemeris evaluations per body here, the same as the previous fixed two iterations (4 per instant).

In Chromium with the real registry and kernels (`.local/solar-shadow-sync/run.mjs`), the 3D offsets placed on the
states at `t` and the map's geometry agree to 0 km for the Sun, the Moon and the four Galilean satellites; one
evaluation costs 0.07–0.15 ms for Earth and 0.3 ms for Jupiter (4 casters, 112 candidates without a radius or state).

Without a state at the emission instant, `shadowLightTimeState` returns, and labels: `'velocity'` when a velocity at `t`
is given (the Moon in 2024: 2.1 mm from the retarded state), `'instantaneous'` otherwise (34 km off), and nothing when
there is no state at `t`. The map uses only `'retarded'` states; the 3D globe keeps a candidate without one at its drawn
state and lists it in `observedEclipse.instantaneous` (`lightTime: 'partial'`). Light-time offsets are seconds of
the UTC Julian day the resolver takes; across a leap second inside the light time they are off by up to 1 s (about 1 km
for the Moon, only at that instant).

## Drawing and cost

The penumbra is shaded by the covered fraction (alpha `0.14 + 0.8·(1 − v)^0.6`), with fine contours at 25, 50 and
75 % covered, a yellow outer edge, and a red (umbra) or orange (antumbra) edge around the central zone. Where the
whole solar disc is below the horizon the layer stays clear and the night layer shows. The layer sits between the
measured image (or, without one, the sphere's own fill) and the SVG of graticule, labels and night, so text stays
on top. It is `pointer-events: none` and never covers the map controls.

A cone test (outer tangent cone of Sun and caster, 2 % wider) skips every pixel no shadow can reach before the
library's model is evaluated; a brute-force pass over the 2024 map confirms it misses no shaded pixel (a pixel with
less than a millionth of the disc covered, Float32 rounding at the edge, counts as unshaded). The raster is at most one
device pixel per CSS pixel (the shadow is smooth), at the measured image's moving resolution while the map is dragged,
zoomed or the clock runs, then once more sharp 200 ms after it rests. Measured:

| Case | Pixels | Evaluated | Time |
| --- | --- | --- | --- |
| Node, 800 × 400 plate carrée, 2024 | 320 000 | 48 585 | 28–30 ms |
| Chromium, 444 × 222 plate carrée at rest | 93 240 | 13 402 | 27–44 ms |
| Chromium, zooming and dragging (moving frames) | — | — | 3–13 ms |
| Chromium, 444 × 420 orthographic at rest | 186 480 | 50 574 | 80–102 ms |

Chromium timings are from the independent fixture (`.local/surface-shadow/run.mjs`, port 5311, Chrome with
SwiftShader, software 2D canvas on this desktop); no phone hardware was measured. The antimeridian is handled by the
inverse itself: on 2023-04-20 05:30 UTC the penumbra is drawn on both edges of the plate carrée (66 and 78 rows).

## One map grid for both layers

The map's inverse at every device pixel (Orbcraft `@dajiaohuang/orbcraft/gpu/eclipse-map`: the closed form of d3's own
inverse, checked against `projection.invert` on a 9 × 9 lattice of pixels, else `projection.invert` per pixel) is
shared by the shadow and the measured image (`src/lib/observedMapRaster.ts`):

- Held by raster size and projection parameters, one grid per raster size (a drag replaces the previous frame's grid
  instead of piling up), within a byte budget from `navigator.deviceMemory`: 48 MiB at 8 GiB, 32 MiB at 4 GiB or when
  the browser does not say, 16 MiB below. A grid costs 25 B per device pixel, 41 B once the measured image has read its
  longitudes; one grid may take half the budget. A bigger one is used for that draw only (the shadow) or not made (the
  measured image then draws by `projection.invert` per pixel, as before, with no memory beyond its own raster).
- Each layer holds the grids while it is mounted; the grids go 2 s after the last hold ends. Turning the measured image
  off leaves the shadow's grid, and a shadow that comes back within that time (the next eclipse instant, React's strict
  mode) finds its grid instead of rebuilding it.
- The measured image reads a held grid when there is one (the clock running, a new image level arriving, the shadow
  having drawn at this size); makes the grid for both when the shadow draws at its size (ratio ≤ 1, e.g. every moving
  frame); otherwise picks per view between a fresh grid and per-pixel inverses. A fresh grid is about 2× faster than
  per-pixel inverses on the azimuthal views but 1.4–1.7× slower on Mollweide (it inverts twice there), so the choice
  starts from that and follows this browser's own ns per pixel, trying the other path every 24th fresh draw. Plate
  carrée without rotation is still one scaled image, and the colour image's level and resolution are unchanged.

Same input, handed-over layers against these (`.local/dual-map/run.mjs`, Chrome with SwiftShader on this desktop, the
real Earth and Mercury packs; no phone hardware): the measured image and the shadow canvas byte-identical in all 13
views × device ratios 1, 2 and 3, the same alpha-0 gaps, both probes identical. Measured-image paint at rest 6–15 ms
instead of 47–245 ms where a grid is held (orthographic and polar, 1×–3×), 28 ms instead of 45 ms for a fresh grid
(azimuthal equidistant), unchanged on Mollweide (per-pixel either way); while zooming and dragging at 2×, 10 ms
(p95 14) instead of 28 ms (p95 37) a frame, and the page's rAF interval p95 33 ms instead of 67 ms. Grids held after
the drag: 3, 34 MB. In Node (`.local/dual-map/bench-reproject.log`) a held grid draws 4–7× faster than per-pixel
inverses. Pixels whose point lies exactly on the edge between two source pixels may take the other one (equally near):
none in the browser runs, at most 4 per view in `tests/surface-shadow-grid.test.ts`.

### Starting playback

On a stationary map with an eclipse, the shadow layer can prepare the lower-resolution
clock grid during an idle callback. It first checks for a retained still grid, an empty
slot, and room for all coordinates at the smaller size, including the longitude and
latitude table. It cannot evict the still grid. A view change cancels pending preparation.
Without an idle callback or room in the budget, the moving view builds its grid on demand.
Both paths use `shadowRasterSize`. Preparing the grid changes neither the time nor the
sampled directions. The checks in `observed-grid-cache.test.ts` cover both budgets.

## Limits

- Geometric shadows of spheres on the map's surface; a uniformly bright solar disc (no limb darkening); no
  atmosphere, refraction, lunar limb profile, terrain or Earth's atmospheric enlargement of its shadow.
- Earth's orientation is `pck00011`'s IAU model, not ITRF/EOP.
- At most four casters per instant; more are counted in the notice.
- The segmented Web build uses Solar's fit of the SPK; its recorded sampled position error applies, not the offsets
  above.
- Illustrative 3D markers and catalogue orbits are never used.

## Checks

```sh
rtk proxy node --experimental-strip-types --test tests/surface-shadow.test.ts tests/shadow-consistency.test.ts
rtk proxy node --experimental-strip-types --test tests/surface-shadow-grid.test.ts tests/observed-grid-cache.test.ts
rtk proxy node .local/dual-map/run.mjs   # real Chromium: handed-over layers vs these, ports 5313/5314
rtk proxy node .local/surface-shadow/run.mjs   # real Chromium, independent fixture on port 5311
rtk proxy node .local/solar-shadow-sync/run.mjs   # real Chromium: map and globe light-time states, cost (port 5312)
```
