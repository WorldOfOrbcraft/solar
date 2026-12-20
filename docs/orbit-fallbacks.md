# Orbit fallbacks from the Orbcraft Solar catalog

When no SPK kernel covers a body at the requested date, the Observation Deck propagates a fixed two-body ellipse. Until
this round many of those ellipses came from far epochs (the Moon's J2000 mean elements, the J2000 Horizons elements of
the Galilean moons and Titan, rounded curated elements for the dwarf planets), and 322 inventory moons and binary
primaries had no orbit at all, so without a kernel they had no position.

Orbcraft 0.47's `@dajiaohuang/orbcraft/solar/catalog` carries one geometric state for 659 of its 662 natural bodies:
J2000/ICRF about the solar-system barycentre at JD 2461041.5 TDB (2026-01-01), read from JPL kernels, with GM from
gm_de440 or SBDB. `scripts/generate-catalog-osculation.mjs` turns those states into osculating ellipses
(`src/engine/ephemeris/catalogOsculation.ts`) and writes `src/data/catalogOsculation.json`; `bun run check` fails when
the file no longer matches the installed catalog.

## What each body gets

| Group | Bodies | Use |
| --- | --- | --- |
| fills | 315 inventory moons and small-body primaries (source `jpl-satellite-inventory`) | The catalog ellipse becomes their orbit. They stay out of default selections and Mission Lab targets. |
| alternates | Moon, Io, Europa, Ganymede, Callisto, Titan | The catalog set joins the source set; `keplerianSetAt` (`src/lib/keplerianSet.ts`) propagates whichever epoch is nearer the date. Before 2013 the source sets are used as before. |
| replacements | Ceres, Pluto, Eris, Haumea, Makemake (source `curated-approx`) | The catalog set replaces the curated set, which measured 2.7–15 million km from SPK even at its own epoch. The curated set stays in `sourceMajorBodies`. |
| skipped | 10 | Named in the JSON: 3 have no catalog state, 7 orbit a parent without a catalog GM (Eris, and six binary primaries). They keep no orbit. |

Method. A moon is osculated about its parent's centre with μ = GM(parent) + GM(moon) (parent only when the moon has no
GM). A heliocentric body is osculated about the Sun with μ = GM☉ + GM(system); when the catalog has moons with GM around
it, the osculated state is the GM-weighted system barycentre (Pluto with Charon, Nix, Hydra and Kerberos; Haumea with
Hiʻiaka and Namaka; Orcus with Vanth; Quaoar with Weywot), because the primary's wobble about that barycentre would otherwise bend the heliocentric
ellipse (for Pluto about 1 % in semi-major axis). The rotation to the scene's J2000 ecliptic is Orbcraft's
`equatorialToEcliptic`, the one the kernel resolver uses. Elements come from the site's `stateToOsculatingElements`
(NAIF OSCELT relations). Unbound states (2I/Borisov) get no ellipse.

The inspector shows which set is in use: the model line reads "Two-body ellipse fitted to the SPK state of 2026-01-01
TDB in the Orbcraft Solar catalog", the epoch line names the catalog and Orbcraft version, and "Date minus element
epoch" gives the distance in time (days, years, revolutions) from the set's epoch, which is not an error bound.

## Measured position error

`bun scripts/perf/orbit-accuracy.mjs` propagates each set to TDB dates around the catalog epoch and compares the position
about the propagation centre (the parent, or the Sun) with the site's own kernel resolver over the full local manifest
(339 kernels, 2020–2031). Run of 2026-12-20, Orbcraft 0.47.0; 25 body-dates without coverage are left out.

Median / 90th percentile error in km, and for the fills the error as a share of the body's distance from its centre:

| Days from 2026-01-01 | Fills (315) | Fills, share of distance | Alternates: source set | Alternates: selected | Replaced: curated set | Replaced: catalog set |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| −365 | 558k / 1.15M | 3.0 % / 8.0 % | 814k / 1.44M | 235k / 610k | 9.80M / 14.9M | 103k / 103k |
| −30 | 5.8k / 9.7k | 0.030 % / 0.059 % | 839k / 1.48M | 19.6k / 55.6k | 10.1M / 15.0M | 0.80k / 2.0k |
| −7 | 0.93k / 1.1k | 0.0047 % / 0.0098 % | 841k / 1.49M | 4.6k / 13.1k | 10.1M / 15.0M | 0.20k / 2.1k |
| 0 | 0 / 0 | — | 840k / 1.49M | 0 / 0 | 10.1M / 15.0M | 0.23k / 2.1k |
| +30 | 5.8k / 10.0k | 0.030 % / 0.054 % | 842k / 1.49M | 18.6k / 56.1k | 10.1M / 15.0M | 0.68k / 2.7k |
| +180 | 145k / 261k | 0.80 % / 1.7 % | 855k / 1.51M | 115k / 332k | 10.3M / 15.1M | 24.6k / 24.8k |
| +365 | 612k / 1.17M | 3.2 % / 9.4 % | 871k / 1.53M | 233k / 612k | 10.4M / 15.2M | 96.9k / 97.1k |
| +1800 | 2.73M / 7.25M | 15 % / 60 % | 742k / 1.69M | 636k / 1.21M | 10.6M / 10.6M | 1.82M / 1.82M |

Per body, source → selected at −30 / +30 / +365 days (km): Moon 57.1k → 9.7k / 39.8k → 12.6k / 69.0k → 31.2k;
Callisto 839k → 253 / 842k → 998 / 871k → 5.6k; Titan 538k → 1.9k / 541k → 1.9k / 560k → 22.3k; Ceres 2.80M → 304 /
2.71M → 331 / 2.23M → 74.8k; Pluto 10.1M → 2.0k / 10.1M → 2.7k / 10.4M → 94.2k. Pluto's 2.1k km at the epoch is the
distance from Pluto's centre to the Pluto–Charon barycentre the ellipse follows.

The barycentric alternative for heliocentric bodies (μ = all catalog GM, centre the solar-system barycentre) was
measured as well: it sits about 950,000 km off at every date within a year, the Sun's distance from the barycentre,
because the scene places heliocentric orbits about the Sun. It is better only five years out, so the Sun is used.

## Limits

- These are fallbacks. Where a kernel covers the body and date, the SPK state is used and nothing here applies; the
  segmented (Vercel) build uses its precomputed states and does not borrow these ellipses.
- A fixed ellipse drifts. Inner moons lose their phase within months (fills: 0.8 % of the orbit radius at 180 days,
  15 % at five years; Io and Europa after a year are no better than the J2000 sets). Nothing hides a far date; the epoch
  line tells the reader how far it is.
- When the date sits midway between two epochs (2013 for the J2000 sets) a drawn orbit that straddles the midpoint can
  show a step where the set changes.
- The catalog epoch is fixed by Orbcraft. A later catalog with another epoch changes the JSON, and `bun run check` asks
  for it to be regenerated.
