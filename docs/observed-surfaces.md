# Measured surfaces on the 3D bodies and the 2D surface map

The Observation Deck's 3D globes and the IAU surface map (Body inspector → IAU surface features → Show on a map) draw a
body's measured global colour image, and its elevation where one exists, from the shared Orbcraft pack
`packs/solar/surfaces` (`manifest.json` plus checksum-pinned level files, read by `@dajiaohuang/orbcraft/solar/surface`).
Both views read through one shared reader, so a level downloaded for one is not fetched or decoded again for the other.
This page states what is drawn, when, and what is not claimed. (中文摘要见末尾。)

## Which bodies

The pack lists 26 bodies: Mercury, Venus, Moon, Earth, Phobos, Mars, Io, Europa, Ganymede, Callisto, Jupiter, Mimas,
Enceladus, Tethys, Dione, Rhea, Titan, Iapetus, Saturn, Uranus, Triton, Neptune, Charon, Pluto, Ceres and Vesta (see the
pack's README for widths and gaps). A Solar body is matched to a pack body by its id (`io`), its `naifId`, or the NAIF
ID its frame id spells out (`naif:601` → Mimas). Nothing is fixed to a list in Solar.

- **3D.** The reference body and the focused body (at most three, or the ids a caller passes as `observedBodyIds`), when the
  surface mode is Orbcraft. A body needs a radius for its globe:
  - Solar's own radius (`src/data/physical.ts`, through the body registry) is used first and never overridden.
  - A watched body Solar has no radius for (Io, Europa, Ganymede, Callisto, Titan, the `naif:` moons, Vesta) takes the
    radius Orbcraft's Solar System catalog (`@dajiaohuang/orbcraft/solar/catalog`) states, with its source (JPL satellite
    physical parameters, JPL planetary physical parameters, SBDB or pck00011). This is a one-way supplement for drawing:
    nothing is written back to Solar's registry or physical table, and a body the catalog has no radius for keeps its
    marker. The catalog (about 200 kB) is loaded only when such a body is first watched (`src/lib/observedBodies.ts`).
  - Watched giants carry an OPAL map on the PCK reference figure. Unwatched giants use
    a procedural display. See [attitude, solar phase and rings](observed-light.md).
  - The Sun takes no measured layer. Bodies that are not watched keep what they had.
- **2D.** The body whose IAU map is open, while "Show the measured global image" is on (default on). Turning it off, choosing
  another body or closing the map releases the image, the elevation and the reader's hold. The inspector offers a map if the body has IAU features or observed imagery. The build derives that small
  availability list from the same manifest. The four gas giants can be explored without named features.

## What is drawn

- **Earth clouds in 3D.** After the measured surface loads, the globe can display a
  separate 2,048 × 1,024 [NASA archive composite](https://science.nasa.gov/earth/earth-observatory/the-blue-marble-true-color-global-imagery-at-1km-resolution/)
  from 2001. Toggle it in the source notice to expose the ground. The cloud layer
  uses a single representative altitude for parallax and projected shade. The date
  control changes illumination. It does not reconstruct weather at that epoch.
- **Colour image.** The pack's 2:1 equirectangular image, east-positive longitude, north up. Transparent source pixels
  (no data) are not filled: the marker colour (3D) or the map's ocean tone (2D) shows there, and the share is measured on
  the first level and printed. For the OPAL giants the notice uses the native mask coverage reported by the source.
  The published Mercury and Venus imagery derives transparency from the original GeoTIFF nodata
  tags. Both coverage masks and their digests accompany the mosaics. Coverage is aggregated at
  each level, so a preview can differ slightly from the source grid.
- **Gaps, with and without a mask.** Only fully transparent pixels contribute to the measured
  missing fraction. Opaque black pixels can be genuine observations. For imagery without a mask,
  including Mars and earlier Mercury and Venus products, the notice uses the source statement
  when available and otherwise reports that unobserved pixels are unmarked. It never interprets
  zero transparent pixels in an unmasked layer as proof of complete coverage.
- **OPAL snapshots (gas giants).** Each is one HST rotation map. The notice prints its rotation and observing window as the
  description states them (Jupiter: 2025a, 2025-12-11 07:24 to 15:22 UT) and says that it is an archived observation, not
  live or current weather; belts and storms change over weeks to years. Colours are a stretched narrow-band composite.
- **Elevation.** 3D: metres above the layer's own datum on the planet's mesh at true scale (exaggeration 1), shown only once
  the colour image is on. 2D: the original samples are kept for the probe, the relief base and the route profile; they are
  never modified. Gaps stay `-32768` / no data.
- **Relief base (2D).** "Base layer → Relief from measured elevation" draws the elevation level shown as shaded relief
  (`src/lib/reliefLayer.ts`, `shadeElevationGrid` of `@dajiaohuang/orbcraft/terrain/shade`, pixel-is-area, wrapped across
  the antimeridian) through the same projection path as the image. The heights are measured; the colours (a neutral ramp
  over the layer's 2nd to 98th percentile, printed under the map) and the light (north-west, 45° up, shade 0.5–1.25) are
  display settings and not the body's illumination at any date. Vertical exaggeration ×1, ×3 or ×10. Gaps are transparent.
  A 2048 × 1024 level shades in about 0.1 s on the main thread, once per level and exaggeration.
- **Route profile (2D).** With two features chosen, the elevation along the great-circle route between them
  (`src/lib/elevationProfile.ts`, `ElevationProfile.tsx`): one sample per cell of the level shown (2 to 400), each the
  unchanged cell value, gaps left as gaps, with lowest, highest, range and summed rises and falls (which depend on the
  spacing). The pointer or the arrow keys read a sample. The route is the arc on the sphere of the cited mean radius, the
  same as the distance printed, not an ellipsoid geodesic or a surveyed path.
- **2D placement.** The image is drawn by the map's own projection, so labels, graticule, circles, route and night lie on
  it exactly. Plate carrée without rotation is one scaled image; every other view (Mollweide, orthographic, polar
  stereographic, azimuthal equidistant) is reprojected pixel by pixel with the projection's own inverse (nearest source
  pixel, nothing smoothed or filled), clipped to the map's outline. While the map moves it is drawn at half resolution (at
  most 120 000 device pixels) and redrawn sharp once it rests (at most 600 000).
- **Probe (2D).** Pointing at the map (or tapping it) reads, at that longitude and latitude, the colour pixel of the level
  shown (RGB or "no data", with the level width) and the elevation cell of the elevation level shown (metres, or "no data",
  with the level width and the datum). Values are the source's, unchanged; the colour is a product value, not albedo. Only a
  pixel where the map shows a point is read (it must project back within half a pixel).
- **Provenance.** `ObservedSurfaceNotice` (bottom left of the 3D canvas; under the 2D map) lists the body, the level shown and
  the level being read, the source and credit with links, the opening sentence of the pack's product description and flags
  from its words (radar, near-infrared, monochrome, enhanced or false colour, approximate natural colour, one-rotation
  snapshot), the no-data shares, the datum, the level cap in force and why, and any level that failed.
  On a small screen it folds: the 44 px summary row always shows the body, the level, the loading state and the credit
  (one line, the full text in its tooltip and in the open part), and toggles the details (`Details` / `Hide`). The open part
  scrolls inside a height cap (`min(46dvh, 20rem)` over the canvas, `min(60dvh, 28rem)` under the 2D map), keeps its scroll
  to itself, and sits bottom left so it does not cover the middle of the globe. The source and full description stay in a
  nested fold, in English and Chinese as before.

## How levels are chosen

`src/lib/observedSurface.ts` (pure) and `src/lib/observedSurfaceLoader.ts` (`ObservedSurfaceManager`) drive both views;
`src/lib/observedSurfaceReader.ts` holds the shared reader per pack URL and cache budget (reference-counted), loading the
manifest and orbcraft's reader on first need, never with the first screen. When the last view lets go the reader waits for
`OBSERVED_IDLE_MS` (30 s) before it and its caches are dropped, so closing a layer and opening it again, or a map closing
while a globe opens, reads nothing again; a request that is cancelled before its reader exists, and a view replaced by one
with another cache budget, release at once.

1. A body's apparent diameter in CSS pixels `D` (3D: the projected sphere; 2D: twice the map projection's scale) gives the
   wanted image width `ceil(pi * D * devicePixelRatio)`.
2. Levels are read one step at a time, smallest first, each only if a larger one is still wanted. Zooming back out aborts a
   read that is no longer wanted.
3. Hard caps: the renderer's `MAX_TEXTURE_SIZE` (3D), the render-quality tier (`auto` 2048 px image / 1024 elevation,
   `balanced` 4096 / 1024, `max` up to 8192 / 4096, each also bound by a byte budget) and `navigator.deviceMemory` when
   reported (it can only lower a tier). The reader's download caches are sized by the cache budget of the tier that opens it.
   A quality change does not start over: the one manager moves its limits (`setBudget`); a tier with other cache budgets
   continues on a reader made for it, and reads wait until that reader exists (nothing is read twice). The level on the
   screen stays, the surfaces a new tier builds receive it in the same turn (before any await, so there is no fall back to
   512), reads go on upward from it, and a level above the new limit is replaced by the largest one that fits. The handed-over
   level lives to the end of that turn only; a body that is gone keeps nothing alive. A level the reader still holds is taken
   directly (the largest such level on the way to the goal) instead of stepping through the smaller ones again.
4. 3D elevation is read at the first level the displayed mesh can use; 2D elevation up to the tier's elevation width.
5. A level that fails is reported and not retried in a loop; the previous level stays. A failed manifest is forgotten, so
   the next request tries again (after 30 s of continued interest in 3D).

## Not claimed

- The 3D globe still sits on Solar's marker (display scale); the image and relief do not change the scientific position,
  size or orientation model. A catalog radius only sizes relief on a globe; it is not shown as Solar's cited radius.
- Elevations are above each product's datum, not above Solar's `radiusKm` sphere.
- Observed colour is a mosaic, often radar, false colour or monochrome, not a true-colour photograph unless the pack says
  so. The OPAL maps are single past rotations, unrelated to the weather on the planet now.
- The 2D map draws the body as a sphere (or the cited triaxial ellipsoid for night and scale); the image is placed by its
  grid's longitude and latitude as published, which may be planetocentric while some gazetteer latitudes are planetographic.
- The 3D camera sees a lit globe when both an observed image and a Sun direction are available.
  The 2D image is read as supplied. Its separate night overlay has its own orientation model.

## Files and checks

| File | Role |
| --- | --- |
| `src/lib/observedSurface.ts` | Budgets, apparent size, level schedule, elevation probe, product notes, OPAL snapshot window, gap statements and mask kind, `naif:` ids. |
| `src/lib/observedSurfaceLoader.ts` | `ObservedSurfaceManager`: per-body schedule, cancellation, fallback, `setBudget`, level hand-over, state for the notice; 3D or 2D targets. |
| `src/lib/observedSurfaceReader.ts` | Pack URL and the shared, reference-counted reader, kept for an idle time after its last view. |
| `src/lib/observedBodies.ts` | Which bodies can carry a surface; Solar radius first, catalog radius as a one-way supplement. |
| `src/lib/observedMapRaster.ts` | Pure 2D reprojection, placement, render ratio and probe. |
| `src/lib/observedMap.ts` | `useObservedMap`: the 2D layers of one body. |
| `src/features/reference/ObservedMapLayer.tsx` | The 2D canvas under the map and the probe read-out. |
| `src/components/ObservedSurfaceNotice.tsx` | Provenance, product type, snapshot window and no-data display (overlay or inline); folds on small screens. |
| `src/lib/planetSurface3d.ts`, `src/components/TrajectoryCanvas3D.tsx` | Globes for watched bodies and the manager's binding to the camera. |
| `tests/observed-surfaces.test.ts` | Regression checks: `node --experimental-strip-types --test tests/observed-surfaces.test.ts`. |

The static pack must be served same-origin at `<BASE_URL>packs/solar/surfaces/` (`manifest.json` and the files it lists,
`.i16.gz` is checked against the stored digest or, when HTTP has already decompressed it, the decoded digest).

## 中文摘要

三维球体与二维 IAU 地名图共用一个 Orbcraft 表面图包读取器（按缓存预算分键、按引用计数；最后一个视图释放后保留 30 秒再清空缓存，
关闭再打开不重复下载），天体按 id、`naifId` 或
`naif:<编号>` 匹配图包，不再固定为 7 颗。三维中被关注的天体（参考与聚焦，最多三个）在 Orbcraft 表面模式下读取实测图；
Solar 没有半径的天体（伽利略卫星、土卫六、`naif:` 卫星、灶神星）只在被关注时用 Orbcraft 星表给出的带出处半径画球，单向补充，
不写回 Solar 的注册表；气态巨行星被关注时改用可贴图的球体显示 OPAL 快照，取消关注恢复程序化示意。二维地图在“显示实测全球影像”
开启时用地图自身的投影绘制影像（等距圆柱直接缩放，其他投影逐像素反算，移动时半分辨率，静止后重绘），关闭、换天体或收起即释放；
探针读出指针处的原始像素和高程像元。OPAL 快照会写明观测时段、说明不是实时天气，并按出处说明列出原生掩膜的缺测比例，图层在缺测处保持透明。
检视器从观测清单识别可用地图。没有收录 IAU 地名的气态巨行星同样可以打开地图。

三维画面按太阳方向照亮有观测影像的星体。缺少太阳位置时使用均匀照明。有姿态模型的巨行星按极轴、扁率和本初子午线显示。
土星环径向颜色取自卡西尼号观测，遮光程度采用近似模型。地球云层是可关闭的 2001 年合成影像，切换时钟只改变光照和朝向。

切换画质时继续使用已有图层，按新上限升降级。水星和金星的透明缺测区来自原始 GeoTIFF 的无数据标记。
对早期无掩膜的资料，说明栏保留出处给出的限制，不能从黑色像素判断缺测。小屏默认折叠，摘要行高 44 像素，展开后可以单独滚动。
