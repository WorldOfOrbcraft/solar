# Content review — batch 2026-12-08 / 内容审定记录

This batch added sourced mission and discovery events, body parameters with
uncertainties, and IAU surface features to the Solar content pack. No value was
written from memory: every shipped value was printed on an official page that a
separate checker re-opened, and the lead reviewed the result.

本批次为太阳系内容包新增有来源的任务与发现事件、带不确定度的天体参数，以及 IAU 地表地名。所有上线数值都印在官方页面上，由独立核对者重新打开页面核对，最后由 lead 终审；没有任何数值凭记忆写入。

## Procedure / 流程

1. **Writers** (Claude Haiku sub-agents, 13 packages of 11–168 rows; at most six ran
   concurrently) followed [content-drafts/2026-12-08/README.md](../content-drafts/2026-12-08/README.md):
   allowed sources are NASA, NSSDC, JPL/NAIF, ESA, JAXA, CNSA, ISRO, the IAU Gazetteer
   and DOI papers; Wikipedia and search snippets are not sources. Each row carries the
   source URL and the exact quoted text.
2. **Checkers** (fresh Haiku sub-agents, never the writer) re-opened every source and
   returned `pass`, `corrected` or `unverifiable` per row ([CHECKER.md](../content-drafts/2026-12-08/CHECKER.md)).
3. **Lead review** ([lead-review.json](../content-drafts/2026-12-08/lead-review.json)) standardised
   mission/spacecraft names, settled conflicts, and added two machine re-reads that
   replace hand-copied numbers:
   - every Gazetteer Feature page (page-default control network and coordinate
     system; +West longitudes converted with `lonEast = (360 − W) mod 360`);
   - every SBDB orbital element at full precision (the API rounds to three
     significant figures unless `full-prec=1`), stored with its epoch.
4. `npm run content:apply` builds `scripts/lib/solar-content.json`; unverifiable rows and
   lead exclusions go to `gaps`. `npm run data:solar-world` exports the pack and runs
   `validateContentPack`; `npm run content:audit` checks reference integrity,
   bilingual labels, source quotes and duplicate records.
5. **Spot check** (`npm run content:spot-check`): a deterministic ≥20% sample per package
   is re-fetched and compared field by field (JPL tables by row, SBDB through the API,
   Gazetteer through the page parser, events by quote and date).

## Results / 结果

| Package | Rows | Pass | Corrected | Unverifiable | Lead excluded | Shipped | Spot-checked |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| T1 Mercury/Venus events | 18 | 17 | 1 | 0 | 0 | 18 | 4/4 |
| T2 Mars events | 17 | 13 | 4 | 0 | 0 | 17 | 4/4 |
| T3 Moon events | 13 | 12 | 1 | 0 | 1 | 12 | 3/3 |
| T4 Outer planet events | 18 | 16 | 2 | 0 | 0 | 18 | 4/4 |
| T5 Asteroid events | 17 | 16 | 1 | 0 | 0 | 17 | 4/4 |
| T6 Comet events | 12 | 9 | 3 | 0 | 0 | 12 | 3/3 |
| T7 Discoveries | 15 | 0 | 13 | 2 | 0 (1 lead-verified) | 14 | 3/3 |
| F1 Planet parameters | 104 | 96 | 5 | 3 | 5 | 96 | 20/20 |
| F2 Moon parameters | 168 | 60 | 87 | 21 | 0 | 147 | 30/30 |
| F3 Small-body parameters | 74 | 4 | 70 | 0 | 0 | 74 | 15/15 |
| G1 Moon/Mercury features | 20 | 19 | 1 | 0 | 0 | 20 | 4/4 |
| G2 Mars/Venus features | 19 | 0 | 19 | 0 | 0 | 19 | 4/4 |
| G3 Outer-moon features | 11 | 2 | 9 | 0 | 2 | 9 | 2/2 |
| **Total** | **506** | **264** | **216** | **26** | **8** | **473** | **100/100** |

Most "corrected" verdicts in F2/F3/G2 replace a paraphrased quote with the page's exact
row; value changes are listed below. Three spot-check rows (Mercury GM in a
pre-formatted table; Akatsuki and Hayabusa dates printed in JST) were confirmed by the lead
reading the page because the matcher could not.

大部分 F2/F3/G2 的 “corrected” 是把转述的引文换成页面原行；实际改动数值的条目见下。抽查中有三条（预排版表格中的水星 GM、以日本时间印出的 Akatsuki 与 Hayabusa 日期）由 lead 直接读页面确认。

Pack totals / 内容包总计: events 19 → 127, entities 685 → 853, relations 688 → 881,
events with SPK coverage 13 → 15, reviewed claims with quotes 0 → 473.

### Value corrections / 数值更正

- Zhurong landing → 2021-05-14 (UTC day).
- Hayabusa2 capsule return → 2020-12-05 (UTC); Giotto Halley flyby → 1986-03-14; Rosetta end of mission → kind `impact`.
- Eris discovery → 2005-01-05 (the discovery date; 2003-10-21 is the date of the images).
- Titan 1655-03-25, Io 1610-01-08, Ganymede 1610-01-07, Callisto 1610-01-07 from the NASA facts pages.
- Charon 1978-06-22 with discoverers James W. Christy and Robert S. Harrington (NASA History; the JPL table lists Christy only).
- Galileo probe entry, Galileo end of mission and Cassini's final plunge use kind `entry`.
- 39 SBDB orbital elements replaced by full-precision values with epoch (e.g. Ceres a = 2.765552595 au, previously 2.77).
- 11 Mars features use the Gazetteer page default (MDIM 2.1) instead of MDIM 2.0 (e.g. Olympus Mons 18.65°N, 226.2°E, Ø 610.13 km).

### Lead exclusions / lead 排除

- Luna 2 impact: two NSSDC pages disagree (12 vs 14 Sep 1959).
- GM of Mars, Jupiter, Saturn, Uranus, Neptune: JPL prints only system GM (planet + moons).
- Baghdad Sulcus (Enceladus), Cassini Regio (Iapetus): the Gazetteer centre lies outside the page's own printed extents.

## Remaining gaps / 剩余缺口

Events: Venera 7 landing, Magellan atmospheric entry, Luna 16 sample return, Chang'e 3/4
landings, Chang'e 5 return, SLIM landing, Ingenuity first flight (no event kind), Voyager 1
at Titan, Voyager 1 heliopause, Vega 2 at Halley, Europa discovery day (NASA facts page not
available), Haumea and Makemake discovery (credit disputed / no dated page). Parameters:
moon geometric albedos (no column in the JPL table), Earth orbital elements (JPL prints the
Earth–Moon barycentre), planet-only GM for the giant planets, mean radii of small bodies
(SBDB prints diameters), and several SBDB GM/density/albedo values that SBDB does not
publish. Features: South Pole–Aitken, Loki Patera, Galileo Regio, Valhalla and Sputnik
Planitia (no Gazetteer Feature page found). The 21 events and coordinate claims that
predate this batch still have no source quote.

Chinese feature names are editorial translations; the IAU English name is shown beside them.

中文地名为编辑译名，界面同时显示 IAU 英文正式名。
