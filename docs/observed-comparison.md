# Observed spheres on the compare page

The compare page (`?page=compare`) shows its parameter table as before. Between the body picker and the table it now has a
section, **Observed spheres · one scale** (实测球面 · 同一比例): the chosen bodies drawn as spheres at one linear scale by
their radii, each carrying the measured global colour image of the shared Orbcraft surface pack. The table is untouched and
does not wait for it. (中文摘要见末尾。)

## What is drawn

| Case | What the reader sees |
| --- | --- |
| The pack has the body and a level has been read | The measured image on a sphere (Orbcraft planet disc), lit by one fixed illustrative light. Where the source left pixels transparent (a coverage mask: Mercury, Venus, the OPAL giants) the sphere shows a flat neutral grey, not filled and not terrain. |
| The pack has the body, still loading or a read failed | A dashed outline of the true diameter and the reason (`loading` / `image unavailable`). |
| Radius known, no measured image (Eris, Haumea, Makemake, most small bodies) | A dashed outline of the true diameter: "no global measured image in the pack, outline only". |
| Radius known, a kind that cannot carry a global image (a comet nucleus) | A dashed outline: "no global measured image for this kind of body". Nothing is asked of the pack. |
| Under 1 CSS px at the scale (Phobos beside Earth) | Not drawn, not enlarged, not read. Named under the figure with its radius and size at this scale. |
| No radius anywhere (Arrokoth) | Named under the figure: "no radius is stated". Nothing is drawn. |

Each body that is read also has the shared `ObservedSurfaceNotice` under the figure (folded; 44 px summary): level shown and
level being read, credit, source and terms links, product flags (radar, near-infrared, monochrome, enhanced or false colour,
approximate natural colour, one-rotation snapshot), the no-data statement and the level cap. Each label under a sphere also
names its product kind ("enhanced colour · one-rotation snapshot"). The legend under the figure states the scale
(`50,000 km = 63 px; 1 px ≈ 794 km`, with a scale bar), the illustrative light, the common viewing angle, grey = no data,
and that colours are the products' own.

## Radius and scale

Radius priority is the one the 3D globes use (`src/lib/observedBodies.ts`, `observedGlobeRadius`), with this page's own cited
radius in the middle:

1. Solar's own table (`src/data/physical.ts`), always first;
2. the mean radius this page's table prints (the reviewed Solar content pack, `meanRadius`);
3. the Orbcraft Solar System catalog (`@dajiaohuang/orbcraft/solar/catalog`), with the source and basis it names
   (`jpl-planet-phys, measured`). The catalog (about 200 kB) is loaded only when a chosen body has neither of the first two.

The list "Radius sources and what is not drawn" gives each body's radius and origin. Nothing is written back to Solar's
registry or tables; a radius only sizes the sphere. Bodies are spheres of that radius: no shape models (small bodies,
flattening), atmospheres, clouds, **rings (Saturn's included)** or relief. Elevation is never read here.

Layout (`ObservedComparisonModel.ts`, pure): diameter = 2 R × `pxPerKm`, the same for every body. The largest body is 176 px
across unless fewer rows are possible by shrinking it (not below 96 px, and never to the point where a body drops under 1 px);
rows wrap at the same scale, centred, bodies bottom-aligned on a baseline per row, in the picker's order. At 342 px wide, six
bodies (Jupiter … Io) take two rows with Jupiter at 116 px.

## Drawing

`ObservedComparisonPaint.ts` loads `@dajiaohuang/orbcraft/gpu/planet-discs` on first draw and draws all spheres in **one**
WebGL2 context (`createPlanetDiscs`, `deferCompile`, 128 MiB resident-image budget). Where WebGL2 is unavailable or the
programs fail it falls back, with a visible note, to the Canvas2D rasteriser (`drawPlanetCanvas`, 32 000 samples per body);
if neither exists only the outlines remain. A change to the layout, viewing angle or decoded level schedules a frame.
While shaders compile the view checks `needsRedraw()`. A completed link refreshes the frame. Other polls leave
the last picture intact. Camera and level changes always take precedence over the poll.

### Recovery

The discs are created with `{ deferCompile: true, mappedOnly: true }` (Orbcraft's measured-image path: opaque image,
natural light, no procedural programs; versions before it ignore `mappedOnly`). `ObservedComparisonRecovery.ts` keeps every
request visible:

- Until the GPU draws **every** requested sphere in one frame (`render` true and `skippedSurfaces` 0), the same discs are
  drawn by `drawPlanetCanvas` on a transparent canvas over the GPU one (`.oc-compare-soft`) and the GPU canvas is hidden.
  This covers the first frame while shaders compile, a context loss (also one the browser never restores), a failed
  program, a thrown render and an image the GPU could not bind. The GPU takes over in the same animation frame as soon as it
  draws the whole scene, with no user input; the software canvas is then shrunk to 1 × 1.
- The software layer is drawn only for a new request (view, level, layout), never by a poll.
- Polls of `needsRedraw()` run every animation frame for 2 s, then every 250 ms, and after 10 s every second, for as long as
  `pending()` says a program is compiling. There is no frame limit: a slow driver, or a water program that links after
  minutes, is still used. A lost context does not poll; `webglcontextrestored` schedules the next attempt.
- A water mask whose program is not ready lets the GPU draw all spheres with the colour rule (`waterFallbacks` > 0);
  polling continues until the mask program links and the frame is redrawn with water.
- The section's `data-drawn` is `gpu`, `software` or `pending`; the GPU canvas carries `data-drawn`, `data-gpu`
  (`ready`, `water-pending`, `water-unavailable`, `compiling`, `lost`, `upload`, `failed: …`, `error: …`), `data-frames` (complete GPU frames only),
  `data-skipped` and `data-water-fallbacks`. A program that completes between drawing and checking the queue still triggers a final repaint. A rejected image falls back to software for the whole scene. A rejected water program retains the imagery and reports that reflections are unavailable. While software discs are shown a status line says why and that the GPU takes
  over again by itself. Where WebGL2 cannot be created at all the page uses the Canvas2D painter as before.
- Without a software canvas (old callers) `createWebglPainter` keeps its contract: `onUnavailable` after 10 s of wall
  clock without a complete frame, or on failure.

No invented terrain: the library fills pixels a colour image leaves transparent with its procedural ground. The page therefore
draws a **copy** of each decoded level composed over a flat neutral base (`composeOpaque`, `#5d646c`); the shared reader's
cached level is only read, never changed. Measured on a half-transparent test image (`run.mjs`, synthetic): roughness of the
gap region 0.23 composed against 3.63 uncomposed (WebGL).
Atmosphere, rings, clouds, relief and strokes are off. The light is fixed (`[-0.28, 0.3, 0.91]`, mostly from the viewer) and
is not any body's Sun phase. All spheres face the same central longitude and latitude (two sliders, 5° steps, keyboard
operable, reset button); the sub-viewer point is east-positive longitude and positive latitude shows the north pole
(checked against `locateOnPlanetDisc`). Image longitude and latitude are as the pack publishes them.

## Water (static mask)

The discs here share one neutral material (`biome: 'metal'`) under the fixed illustrative light. Orbcraft's colour rule for
open water (`b > max(1.3 r, 0.92 g)`) only applies to its ocean biome, so before this change every sea on Earth was shaded
as dry ground (gloss 0.035, roughness 0.8), turbid and shallow water included. Where the pack has static water coverage for
the **exact width** of the colour level on a sphere, the view now passes it as the disc's `surfaceWater`
(`ObservedComparisonWater.ts`); the shader then reads water from the mask instead of the colour. Only gloss, roughness
and the calm specular normal change; colour, alpha and brightness of the image are untouched.

- **Which bodies.** Only those whose pack entry has a `water` layer: today Earth (NASA Blue Marble NG land/water mask,
  widths 512, 2048, 4096, 8192, each the width of an Earth colour level). No other body, and no other view (the 3D globes
  and the 2D map never call `manager.waterMask`), makes a request.
- **When.** After the colour level is on the sphere: the first image is never held back for its mask. The mask is read
  through the same shared reader (`ObservedSurfaceManager.waterMask(id, width, signal)` → Orbcraft
  `reader.waterMask(naif, width, signal)`), so it shares its cache, its 30 s idle time and its cancellation.
- **Exact pairing.** A mask is attached only to the image of exactly its width and height. On a level step the pair on
  screen (image and mask) stays until the next level's mask is in, for at most 2.5 s, so water does not blink off and on;
  after that the new level is shown without water until its own mask arrives. A neighbouring level's mask is never used.
- **Alpha and no data.** The image is composed onto opaque no-data grey before drawing, which hides its alpha from the
  renderer. Where the manifest attests the level fully opaque (`opaque: true`, Earth) the mask is drawn as published (the
  shared bytes, no copy). Otherwise the view draws a copy gated by the image's alpha (`gateWaterByAlpha`), so a pixel the
  source left without data is never water; if the alpha cannot be read (wider than 4096, tainted) the mask is not used.
- **Failures.** A missing file, a checksum or size mismatch, or a mask of the wrong size leaves the sphere drawn as before
  (no water) and the label says "water mask unavailable, seas lit as ground"; that width is not read again while the view
  lives. A reader without the water API (Orbcraft before preview.10) or a pack without the layer gives the old picture
  with no request. Until the mask program has compiled the library draws the colour rule (`waterMaskFallbacks`), and the
  painter draws again once it links.
- **Memory.** A mask is a quarter of its colour level: 2048 wide is 2 MiB in the reader's own water cache (Orbcraft
  default 12 MiB) and about 2.7 MiB on the GPU with mipmaps, inside this view's 128 MiB disc budget. Earth is at most
  176 px across here, so its level stops at 2048 even at dpr 2 (π × 176 × 2 ≈ 1106). Replaced or removed masks have their GPU copy released with their image, 600 ms
  later; their bytes belong to the shared reader and are never written.
- **Meaning.** A fixed 2000s MODIS land/water class (ice shelves are land, sea ice is not represented), not that moment's
  coastline, sea ice, tide or water colour. The legend under the figure explains the limits and links the source.
- **Polar correction.** The reader requests `polarWaterCorrection`. For known NASA mask checksums, Orbcraft uses
  NASA ocean classifications and NOAA ETOPO 2022 to correct spurious water near the South Pole and two date-line
  gaps in the Arctic and Ross Sea. It changes the decoded mask for display only. Unknown levels keep the original
  coverage. The colour image and the archived water files stay unchanged.

## Loading and lifetime

- The compare route only imports `ObservedComparisonSlot` (3 kB + 2.5 kB CSS, minified). The slot renders the heading and a
  reserved space, and fetches the section (`ObservedComparison`, the disc module, the pack manifest and levels) only when it
  is within 240 px of the viewport and the browser is idle (`IntersectionObserver` + `requestIdleCallback`).
- Reads go through `createObservedSurfaceManager` over `observedPackLoader(observedPackUrl(BASE_URL))`: the same shared,
  reference-counted reader and level scheduler as the 3D globes and the 2D surface map, so a level read for one is not
  downloaded or decoded again for another. Only colour images are read (`elevationMinPixels: Infinity`; no clouds), plus
  a body's static water mask where the pack has one (see Water). The
  wanted level follows each sphere's diameter and the render-quality tier, device memory and a 4096-wide cap of this view.
- Picker changes bind and unbind bodies; a replaced or removed level is let go 600 ms after its successor was handed over.
  Leaving the page disposes the manager (the shared reader is released at once and dropped after its 30 s idle time), frees
  the composed canvases and releases the GL context (`WEBGL_lose_context`).
- A load or render failure stays inside the section (error boundary); the table above is unaffected.

## Checks

- `node --experimental-strip-types --test tests/observed-comparison.test.ts` (14 checks): radius priority; drawable kinds;
  one scale and baselines; narrow widths and wrapping; sub-pixel and no-radius exclusion; scale bar; view angle against the
  library's inverse; modes; the real 42 offered bodies (26 with a pack surface, 15 outlines with a radius, 1 with none);
  first-screen import contract; no second pack reader.
- `node --experimental-strip-types --test tests/observed-comparison-idle.test.ts` checks that waiting for the
  base and water shaders draws no redundant frames. It covers changed views, context restoration and disposal.
- `node --experimental-strip-types --test tests/observed-comparison-recovery.test.ts` (8 checks, fake GPU and clock): poll
  cadence and outcomes, the options passed, software first frame and GPU takeover after 15 s, water picked up after 30 s,
  900 drag steps (one software draw per request), loss for 20 s and restore, failure, throw and refused upload, the old
  contract without a layer, and release of every frame, timer and listener.
- `.local/compare-recovery/probe.mjs` (real Chrome, D3D11 RTX 5070 Ti and SwiftShader, isolated builds of this tree against
  the installed preview.11 and, aliased read-only, Orbcraft next with `mappedOnly`; not committed): per-sphere ink of
  Earth ≥ 0.5, Mars and Moon ≥ 0.9 in every screenshot. Cold, `khr:base1:15000`, `khr:natural:15000`,
  `khr:water:15000`, 15 s drags with natural (8 s) or water (20 s) delayed, loss for 1 s, 15 s and without restore,
  injected link failure, no WebGL, an image change (Moon → Venus → Moon) and 5 s still (0 polls, 0 clears) all pass.
  Cold first visible frame 1.0–1.1 s (software) against 2.5 s before; see `.local/compare-recovery/RESULTS.md`.
- `node --experimental-strip-types --test tests/observed-comparison-water.test.ts` (12 checks): exact pairing, no read
  without a layer, level steps without a blink and with a deadline, cancellation and late results, failures (read,
  checksum, size, unpairable, synchronous throw) not retried, reader without the API, alpha gating without writing shared
  data, every image and mask released once, only an asking view reads a mask, no other source file reads one.
- `.local/compare-water/run.mjs` (real Chrome, SwiftShader, port 5311; isolated: Orbcraft `solar/surface` and
  `gpu/planet-discs` aliased to the next sources, pack served read-only; not committed): 30 checks — Earth on with the
  2048 mask (GPU `waterFallbacks` 0), only `earth/water-*` requested and only after the colour level, corrupt and 404
  masks fall back with Mars and the Moon pixel-identical, Canvas fallback, switching, preview.9 reader, Solar's own synced
  pack, a pack without the layer. Earth with and without the mask differs in 17.7 % of its disc pixels (mean Δ 2.9, max
  117 of 765, RGB sum) at 1280 × 900: a gloss change on the sea under the fixed light, not a colour change.
- `.local/compare-spheres/run.mjs` (real Chrome, SwiftShader, Solar's dev server on port 5310; not committed): 75 checks in
  the last full run (default, small and missing bodies, masked bodies at dpr 2, keyboard, switching, unmount and release,
  Canvas fallback, phone 390×844, Chinese, synthetic gap image, cost). `size.mjs` bundles the section alone.

Measured (dev server, SwiftShader software GL, six bodies; not a hardware GPU and not a production build):

| | Desktop 1280×900 | Phone 390×844, dpr 2, CPU 4× |
| --- | --- | --- |
| Table appears; section chunk requested | 603 ms; 624 ms | 1062 ms; 1336 ms |
| Table → six spheres drawn | 1.1 s | 1.4 s |
| Pack files read (levels) | 7, 2.1 MB (Jupiter 2048 dominates) | 8, 3.1 MB |
| Redraw after a slider step | 27–40 ms (first after idle ≈ 350 ms) | 139–174 ms |

Long tasks in these runs are mostly the dev server's unminified module compile; no production long-task figure was taken.

## Not claimed

- The recovery runs used one NVIDIA D3D11 device in headless Chrome, simulated loss (`WEBGL_lose_context`) and JS-level
  delays and failures; Intel, AMD, mobile GPUs and real GPU resets were not tested. Without `KHR_parallel_shader_compile`
  (SwiftShader) compilation still blocks creation and no software frame appears first.
- Hardware-GPU speed and a production build were not measured. Canvas fallback is "close to, not identical with" the GPU
  shader (the same image shades slightly differently).
- Sizes follow the radius used; they say nothing about shape. Colours are products (radar, near-infrared, enhanced), not
  photographs unless the pack says so. Sources, licences and gaps are those of the shared notice.
- Changing the picker can make the page reload its table data (existing behaviour: its loading line replaces the page for a
  moment); the section then remounts and reads from the shared reader again (kept 30 s, so usually without downloads).
- If a GPU cannot hold all textures within the budget the library would show its own ground; the budget (128 MiB for at most
  six levels of at most 2048 × 1024 here) is sized so that does not occur, and `canvas.dataset.uploads` lets a check see it.

## 中文摘要

比较页在选择器与参数表之间新增「实测球面 · 同一比例」：所选天体按半径画在同一线性比例上，球面用共享图包的实测全球颜色图
（Orbcraft 行星圆盘，一个 WebGL2 上下文，不可用时改用 Canvas 并注明）。半径优先级与 3D 地球相同：Solar 物理表，其次本页表格
引用的平均半径，最后 Orbcraft 目录（注明出处）。图包没有的天体只画直径轮廓；小于 1 像素的天体不画、不放大，在图下用文字注明；
没有半径的天体只在文字中说明。图包为某天体提供与彩色档同宽的静态水陆掩膜时（目前只有地球，NASA Blue Marble），
该档读完后再读同宽掩膜作为圆盘的 `surfaceWater`，只改变示意光下海面的反光和粗糙度，不改颜色；换档时旧的图与掩膜成对保留，
直到新档掩膜到达（最多 2.5 秒），绝不把相邻档的掩膜配给另一档。掩膜缺失、校验失败、尺寸不符或读取器没有该接口时按原样绘制并注明。
其他天体和 3D、2D 视图不发任何掩膜请求。掩膜缺测处是平涂灰色，不填充、不生成地貌；光照是统一的示意光，不是真实太阳相位；每个天体用
共享的来源/许可说明，并标注雷达、增强色、快照等产品类型。不画环（含土星环）、大气、云和地形。该区块延迟加载（接近视口且空闲
后才取），与 3D 球和 2D 地图共用同一个读取器，换天体或离开页面时释放读取、画布和 GL 上下文，不影响参数表。

恢复：圆盘以 `deferCompile` 和 `mappedOnly` 创建。GPU 未能在一帧内画全所有球时，同一组实测图先由 Canvas2D 软件画在上层透明画布上。
未能画全的情形包括编译中、上下文丢失、失败、抛错和图像上传失败。GPU 一旦画全就在同一帧自动切回，不需要用户操作。软件层只在请求变化时重画，
轮询不会触发重画。编译轮询先逐帧进行 2 秒，之后每 250 毫秒一次，10 秒后改为每秒一次，没有帧数上限，所以迟到的水面程序仍会被用上。
`data-drawn` 与状态行如实说明当前由 GPU 还是软件绘制。
