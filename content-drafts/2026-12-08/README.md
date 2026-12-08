# Solar content drafts — batch 2026-12-08

Solar Atlas (https://solar-five-woad.vercel.app/) is a **real scientific site**. Drafts in this
directory are written by writer agents, checked by independent checker agents, then reviewed by
the lead engineer before anything reaches the site data. Raw drafts never ship directly.

## Hard rules (all packages)

1. **Never invent** a fact, date, number, uncertainty, quote, URL, page number or name. If you
   cannot find it in an allowed source, leave the field `null` and add an entry to the file's
   `gaps` array explaining what is missing. A short honest draft beats a long invented one.
2. Every value or date must come from a page you actually opened in this session. Put the URL in
   `source.url` and copy a **short verbatim excerpt** (≤ 200 characters) from that page that shows
   the value into `source.quote`. Do not paraphrase inside `quote`.
3. Allowed sources: NASA (nasa.gov, science.nasa.gov, nssdc.gsfc.nasa.gov, jpl.nasa.gov,
   ssd.jpl.nasa.gov, naif.jpl.nasa.gov), ESA (esa.int), JAXA (jaxa.jp, global.jaxa.jp), CNSA /
   ISRO official sites, the IAU / USGS Gazetteer of Planetary Nomenclature
   (planetarynames.wr.usgs.gov), IAU (iau.org), and peer-reviewed papers (doi.org links).
   **Not allowed:** Wikipedia, blogs, news sites, AI summaries. (Wikipedia may help you find an
   official URL, but never cite it.)
4. Dates are **UTC calendar dates** `YYYY-MM-DD`. If the source gives a local time (e.g. PDT,
   Moscow time), convert to UTC and say so in `timeBasis`. If the source gives no time and no zone,
   write `"timeBasis": "date as published, zone not stated"`. If two official sources disagree,
   keep both in `notes` and pick neither silently.
5. Bilingual: every `title`/`name` has `en` and `zh`. Chinese uses the established Chinese name of
   a mission (e.g. 旅行者 1 号, 卡西尼号, 信使号, 好奇号) — use simplified Chinese, full-width
   punctuation, a space between Chinese and Arabic numerals as in `旅行者 1 号`.
6. Write **only your own output file** (path given in your task). Valid JSON, UTF-8, 2-space indent.
   Do not edit any other file in the repository. Do not run git.

## Output file shape

```json
{
  "package": "<package id>",
  "writer": "haiku",
  "items": [ ... ],
  "gaps": [ { "item": "<what>", "reason": "<why it could not be sourced>" } ]
}
```

## Schema A — timeline events (packages `T*`)

```json
{
  "id": "voyager2-neptune",
  "date": "1989-08-25",
  "kind": "flyby",
  "title": { "en": "Voyager 2 flies by Neptune", "zh": "旅行者 2 号飞掠海王星" },
  "target": "neptune",
  "mission": { "id": "voyager2", "en": "Voyager 2", "zh": "旅行者 2 号" },
  "spacecraft": { "id": "voyager2", "en": "Voyager 2", "zh": "旅行者 2 号" },
  "source": {
    "title": "NASA Voyager 2 mission page",
    "url": "https://science.nasa.gov/mission/voyager/voyager-2/",
    "quote": "<verbatim excerpt containing the date>"
  },
  "timeBasis": "UTC stated by source",
  "notes": ""
}
```

A second real example already on the site:

```json
{
  "id": "huygens-titan", "date": "2005-01-14", "kind": "landing",
  "title": { "en": "Huygens lands on Titan", "zh": "惠更斯号在土卫六着陆" },
  "target": "titan",
  "mission": { "id": "cassini-huygens", "en": "Cassini–Huygens", "zh": "卡西尼－惠更斯" },
  "spacecraft": { "id": "huygens", "en": "Huygens probe", "zh": "惠更斯号探测器" },
  "source": { "title": "NASA Cassini mission timeline", "url": "https://science.nasa.gov/mission/cassini/the-journey/timeline/", "quote": "..." }
}
```

- `kind` is one of: `launch`, `flyby`, `arrival` (orbit insertion or rendezvous/station arrival),
  `landing` (soft landing or touchdown), `impact` (deliberate or end-of-mission impact),
  `sample-return` (sample capsule reaches Earth), `end` (end of mission / last contact),
  `discovery`.
- `id` is kebab-case, unique, `<spacecraft>-<target or action>`.
- `target` must be one of the existing site IDs below. If the target is not listed, write
  `"target": "new"` and add `"newTarget": { "id": "<kebab id>", "type": "asteroid|comet|moon", "en": "...", "zh": "...", "designation": "<official designation, e.g. 101955 Bennu, 9P/Tempel 1>" }`.
  For launches, the target is `earth`.
- Existing site target IDs: `sun mercury venus earth moon mars jupiter saturn uranus neptune pluto
  ceres eris haumea makemake io europa ganymede callisto titan 67p`; other moons use NAIF IDs:
  `naif:401` Phobos, `naif:402` Deimos, `naif:601` Mimas, `naif:602` Enceladus, `naif:603` Tethys,
  `naif:604` Dione, `naif:605` Rhea, `naif:607` Hyperion, `naif:608` Iapetus, `naif:609` Phoebe,
  `naif:701` Ariel, `naif:702` Umbriel, `naif:703` Titania, `naif:704` Oberon, `naif:705` Miranda,
  `naif:801` Triton, `naif:802` Nereid, `naif:901` Charon; asteroids use `asteroid:<number>`, e.g.
  `asteroid:4` Vesta, `asteroid:16` Psyche, `asteroid:21` Lutetia, `asteroid:243` Ida,
  `asteroid:433` Eros, `asteroid:951` Gaspra, `asteroid:2867` Šteins, `asteroid:25143` Itokawa,
  `asteroid:65803` Didymos, `asteroid:152830` Dinkinesh, `asteroid:162173` Ryugu,
  `asteroid:486958` Arrokoth.
- Existing mission/spacecraft IDs to reuse: `voyager1`, `voyager2`, `cassini-huygens` (spacecraft
  `cassini`, `huygens`), `dawn`, `messenger`, `new-horizons` (spacecraft `newhorizons`), `juno`,
  `apollo-11` (spacecraft `eagle`).

## Schema B — body physical and orbital parameters (packages `F*`)

One item per (body, parameter):

```json
{
  "body": "mars",
  "parameter": "meanRadius",
  "value": 3389.5,
  "uncertainty": 0.2,
  "unit": "km",
  "source": { "title": "JPL SSD Planetary Physical Parameters", "url": "https://ssd.jpl.nasa.gov/planets/phys_par.html", "quote": "<the table row, verbatim>" },
  "notes": ""
}
```

Allowed `parameter` names and their **fixed units** (convert only by exact powers of ten, and say
so in `notes`; never round):

| parameter | unit | meaning |
| --- | --- | --- |
| `meanRadius` | km | volumetric mean radius |
| `equatorialRadius` | km | equatorial radius |
| `mass` | kg | mass (write as a JS number such as `6.4171e23`) |
| `gm` | km^3/s^2 | gravitational parameter |
| `bulkDensity` | g/cm^3 | bulk density |
| `siderealRotationPeriod` | d | sidereal rotation period, negative = retrograde if the source says so |
| `siderealOrbitPeriod` | d | sidereal orbital period |
| `geometricAlbedo` | 1 | geometric albedo |
| `equatorialGravity` | m/s^2 | equatorial surface gravity |
| `escapeVelocity` | km/s | escape velocity |
| `semiMajorAxis` | au (heliocentric) or km (moons) | say which epoch / reference |
| `eccentricity` | 1 | |
| `inclination` | deg | name the reference plane in `notes` (ecliptic, Laplace plane, ...) |

`uncertainty` is the ± value printed by the source (same unit), or `null` if the source prints
none. If the source writes `3389.5 ± 0.2` the value is 3389.5 and the uncertainty 0.2.
If the source gives the period in hours or years, convert to days and record the original in
`notes` (1 h = 1/24 d exactly; 1 Julian year = 365.25 d).

## Schema C — IAU surface features (packages `G*`)

```json
{
  "id": "olympus-mons",
  "body": "mars",
  "name": { "en": "Olympus Mons", "zh": "奥林波斯山" },
  "featureType": "Mons",
  "lat": 18.65,
  "lonEast": 226.2,
  "diameterKm": 0,
  "approvalYear": 1973,
  "origin": "<short paraphrase of the gazetteer's 'Origin' field>",
  "source": { "title": "Gazetteer of Planetary Nomenclature · Olympus Mons", "url": "https://planetarynames.wr.usgs.gov/Feature/<number>", "quote": "<verbatim excerpt with the coordinates>" },
  "coordinateSystem": "<as printed, e.g. Planetocentric, +East, 0 - 360>",
  "notes": ""
}
```

- Use the Gazetteer's own **Feature** page for each feature (the URL ends in `/Feature/<number>`).
- `lat` is the centre latitude (north positive); `lonEast` is the centre longitude **east-positive**
  in degrees as printed for an east-positive system. If the page only gives a west-positive
  longitude, write it in `notes` and put `null` in `lonEast` — the lead converts it.
- `zh` names are translations: use the established Chinese name if one is in common use,
  otherwise a careful translation of the descriptor (`Mons` 山, `Planitia` 平原, `Crater` 环形山 /
  撞击坑, `Vallis` 谷, `Chasma` 深谷, `Mare` 海, `Regio` 区, `Rupes` 峭壁, `Linea` 线状地貌...).
