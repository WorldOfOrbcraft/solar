# Data sources and licences

[中文版](./DATA_SOURCES-CN.md)

Solar Atlas source code is MIT-licensed ([LICENSE](../LICENSE)). Data keeps the terms of the
institution that published it. Every reviewed value in `public/packs/solar.json` and the CSV
downloads carries its source URL and the quoted source text, so each record can be traced
to its origin without this page.

## Scientific data used at runtime or in the content pack

| Source | What Solar Atlas uses | Terms |
| --- | --- | --- |
| NASA/JPL Solar System Dynamics — planetary physical parameters, approximate planetary elements, astrodynamic constants, satellite physical parameters and mean elements (`ssd.jpl.nasa.gov`) | Reviewed body parameters in the content pack and comparison page | US Government work; no copyright in the US. Credit NASA/JPL-Caltech. |
| NASA/JPL Small-Body Database and SBDB API (`ssd.jpl.nasa.gov`, `ssd-api.jpl.nasa.gov`) | Small-body parameters (orbital elements re-read at full precision with their epoch), SBDB covariance examples, comet Borisov conic reference | As above. |
| NASA/JPL HORIZONS | Frozen state/uncertainty references for Borisov and asteroid packs | As above. |
| NASA NAIF SPICE kernels (DE440 planetary ephemeris, satellite and spacecraft SPK files, PCK00011, `naif.jpl.nasa.gov`) | Ephemerides, body radii and orientation; SPK `EphemerisRef` records in the pack | US Government work. The SPK files are served byte-for-byte with their SHA-256. |
| NASA NSSDC fact sheets and NSSDCA mission pages (`nssdc.gsfc.nasa.gov`) | Mission dates and body parameters | US Government work. |
| NASA Science and NASA History pages (`science.nasa.gov`, `www.nasa.gov`, `ntrs.nasa.gov`) | Mission and discovery dates, quoted in the evidence of each event | US Government work. Images are not copied. |
| IAU Gazetteer of Planetary Nomenclature, maintained by USGS Astrogeology (`planetarynames.wr.usgs.gov`) | Names, centre coordinates (page-default control network and coordinate system, converted to east-positive longitude) and diameters of surface features | USGS data is public domain; feature names are approved by the IAU. Chinese feature names on this site are editorial translations, not IAU values. |
| Orbcraft Solar System catalog (`@dajiaohuang/orbcraft/solar/catalog`, built from the JPL kernels, gm_de440 and SBDB above) | One SPK state per natural body at 2026-01-01 TDB and GM, turned into fallback ellipses ([orbit fallbacks](./orbit-fallbacks.md)) | As the JPL sources it reads; the catalog code is MIT. |
| Minor Planet Center MPCORB | Asteroid catalogue releases (separately versioned dataset) | Free to use with acknowledgement of the MPC. |
| ESA Gaia DR3 (`gea.esac.esa.int`) | Star fields and Gaia covariance experiments | ESA/Gaia/DPAC, CC BY-SA 3.0 IGO. |
| IERS Earth orientation (finals2000A) | Ground-observer and eclipse examples | IERS products are free to use with citation of the IERS. |
| ESA, JAXA, CNSA and ISRO mission pages (`esa.int`, `sci.esa.int`, `global.jaxa.jp`, `isas.jaxa.jp`, `hayabusa2.jaxa.jp`, `cnsa.gov.cn`, `isro.gov.in`) | Mission event dates | Short quotations with links for verification; the pages remain © their agencies. No images or long text are copied. |
| DOI-registered papers (`doi.org`) | Dates or parameters where a paper is the primary publication | Short quotations with citation. |

## Third-party software

| Package | Licence |
| --- | --- |
| @dajiaohuang/orbcraft (upstream GitHub release tarball; version per `package.json` and `bun.lock`) | MIT |
| React, React DOM, Three.js, procedural-planets, Vite | MIT |
| GoFA v1.19.1 with SOFA routines (backend) | MIT and SOFA terms — see [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) |
| playwright-core (development measurement scripts only, not shipped) | Apache-2.0 |

## Reviewed content batch 2026-12-08

The review procedure, per-package counts and remaining gaps are recorded in
[content-review-20261208.md](./content-review-20261208.md).
