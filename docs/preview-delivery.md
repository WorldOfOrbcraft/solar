# Preview delivery / 预览版交付

The preview is a build-time product profile of the same Web frontend, not a separate UI or a runtime query switch. It does not reduce the full all-known-body data goal. / 预览版是同一 Web 前端的构建时产品配置，不是另一套界面，也不能通过 URL 参数切换权限；它不缩减完整版的全天体数据目标。

## Build and verify / 构建与验证

GitHub Pages delivers static files and a fixed data snapshot. Positions and trajectories are computed in the browser. The preview build clears `VITE_SOLAR_API_BASE_URL`, including values inherited from `.env`; it cannot be turned into a backend-dependent client by deployment configuration. / GitHub Pages 交付静态文件和固定数据快照，位置与轨迹在浏览器内计算。预览构建会清除 `VITE_SOLAR_API_BASE_URL`（包括 `.env` 中的值），部署配置不会将它变成依赖后端的客户端。

Install dependencies with `bun install --frozen-lockfile`. Install the exact immutable dataset archive referenced by `.github/asteroid-dataset.json`, verify its `assetSha256` before extraction into `public/data/asteroids`, and run `bun run validate:data`. Do not substitute a newly generated dataset with a different identity. / 先运行 `bun install --frozen-lockfile`。获取 `.github/asteroid-dataset.json` 指定的不可变数据归档，解压到 `public/data/asteroids` 前核对 `assetSha256`，然后运行 `bun run validate:data`。不要替换成身份不同的新生成数据。

```bash
bun run build:preview
bun run preview -- --host 127.0.0.1
```

Open the displayed local `/solar/` URL. Do not run Web builds concurrently: all Web profiles currently write `dist`; native projects are independent. / 打开终端显示的本地 `/solar/` 地址。不要并行运行 Web 构建：当前 Web 配置共用 `dist`；原生项目独立构建。

| Command / 命令 | Product / 产品 | Data boundary / 数据边界 |
| --- | --- | --- |
| `bun run build` | Full Web / 完整 Web | Default Pages-window SPKs; catalog omitted by default / 默认 Pages 时间窗口 SPK，默认不复制目录 |
| `bun run build:deploy` | Full Web artifact / 完整 Web 产物 | Full catalog for full-product validation; not the Pages upload / 完整目录用于完整版验证，不作为 Pages 上传产物 |
| `bun run build:preview` | Curated Web preview / 精选 Web 预览 | Allowed SPK dependency closure and mobile display sample only / 仅允许天体的 SPK 依赖闭包与手机展示样本 |

Product availability and scientific time coverage are different dimensions. A full product does not automatically mean full-window SPKs; a visible body does not imply a valid state at every epoch. / 产品可用性与科学时间覆盖是不同维度。完整产品不自动表示完整时间窗口 SPK；可见天体也不表示任意历元都有有效状态。

## 67P availability

Comet 67P has a source-backed SPK in the full profile but is not included in the current preview profile. Preview users see it as full-version-only, and its SPK is not packaged in that product. / 彗星 67P 的来源星历属于完整版，当前精选预览版尚未包含它。预览用户会看到仅完整版可用提示，该产品也不会打包其 SPK。

## Included and restricted / 开放与受限内容

`src/data/preview-profile.json` is the shared policy source. It enables the Observation Deck/Explorer, Element Space, Stories and Evidence; selected planets, moons and binaries; three lessons; at most 4,383 history days and 360 trajectory samples; and the pinned 8,000-record mobile display sample on both desktop and mobile. A filtered view may show fewer points. Source catalog totals and validation reports describe the original source, **not** delivered or selectable coverage. / `src/data/preview-profile.json` 是共用策略来源：开放综合看板/探索器、轨道要素、课程与证据页，精选行星、卫星与双星，三组课程，最多 4,383 天历史与 360 个轨迹采样点，桌面和手机均使用固定的 8,000 条手机展示样本。筛选后点数可能更少。源目录总数与校验报告描述的是原始来源，**不是**实际交付或可选覆盖量。

Catalog search/scan, Events Lab, Mission Lab, other scenes and objects remain visible but cannot start restricted actions or fetch full-only resources. Keyboard/touch activation opens an explanation. A denied deep link is kept unchanged until the visitor explicitly chooses to explore the preview; dismissing the explanation does not silently replace that link. Full-client destinations are currently unset, so no invented app/store/backend link is shown. Makemake can be inspected but its missing precise state remains explicit. / 全量目录检索/扫描、事件实验室、任务实验室及其他场景和天体保留可见入口，但不能执行受限操作或下载完整版资源。键盘和触屏操作会打开说明。受限深链接保留不变，直到用户明确选择探索预览；关闭说明不会暗中替换链接。完整版入口目前未配置，不显示编造的应用、商店或后端地址。Makemake 可以查看信息，但精确状态缺失仍明确标注。

## Artifact and cache identity / 产物与缓存身份

Every build publishes `product-availability.json` and `ephemeris-manifest.json`. `build-info.json` records the product and availability hash. Runtime workers use the same selected manifest; packing recursively includes required source-specific dependencies and verifies exact SPK hashes and bytes. The preview closure contains 41 files totaling 92,071,936 SPK bytes after adding the four SAT456 identities (NAIF 619–622); this is an artifact count, not a count of bodies with complete states. / 每次构建发布产品与星历清单，构建信息记录产品及可用性哈希。运行时 worker 使用相同清单；打包递归包含各来源所需依赖并验证 SPK 哈希与字节数。加入四个 SAT456 身份（NAIF 619–622）后，预览闭包有 41 个文件、92,071,936 字节 SPK；这是产物数，不是状态完整的天体数量。

Preview catalogs live under `data/asteroids/preview/<availability-sha256>/releases/<source-version>/`, never replacing immutable full manifests at `data/asteroids/releases/`. Only source metadata/validation, summary and the mobile display sample are copied; desktop samples, lookup/search indexes and full shards are absent and unadvertised. The delivery manifest hashes delivered files separately from source identity. / 预览目录按可用性哈希单独命名，不覆盖现有不可变完整清单。仅复制来源元数据/验证、摘要及手机展示样本；不包含或宣称桌面样本、检索索引或完整分片。交付清单分别记录交付文件哈希与来源身份。

IndexedDB keys retain complete URLs. Preview versions include both the availability hash and source release. Stale-version eviction is product-scoped, while full and preview records share one global LRU budget: at most 256 MiB, further reduced by reported storage quota. This is a bounded, best-effort cache, not a persistent offline download guarantee. / IndexedDB 键保留完整 URL；预览版本同时包含可用性哈希和源发布身份。同一产品内清理旧版本，完整与预览记录共用一个全局 LRU 预算：最多 256 MiB，并根据浏览器存储配额进一步降低。这是有界、尽力而为的缓存，不是永久离线下载保证。

## Pages publication and full clients / Pages 发布与完整版客户端

The preview overview explains the fixed 8,000-record sample, selected scenes, three lessons and scientific limits in English and Chinese. Its project link leads to the actual repository and setup instructions, not an unshipped client. / 预览说明以中英文介绍固定的 8,000 条样本、精选场景、三组课程和科学限制；项目链接指向真实源码仓库与部署说明，不冒充尚未发布的客户端。

Local validation on 2026-09-10 installed the exact pinned archive (SHA-256 `bcf692808b7b9ba8ab8c556efff7d4f0ec1b4034b2d45fb027070059dca955f2`) and validated its 1,561,171 source records. All 16 preview browser tests passed with real packaged data and an intentionally invalid inherited backend URL. The artifact was about 92.4 MiB, of which the delivered catalog was 917,710 bytes; only its fixed display sample is included. These are local artifact results, not proof of publication. / 2026-09-10 本地验证安装了上述固定哈希的数据包，并校验 1,561,171 条源记录。使用真实打包数据并故意注入无效后端地址时，16 项预览浏览器测试全部通过。产物约 92.4 MiB，其中交付目录为 917,710 字节，只含固定展示样本。这是本地产物验证，不代表已上线。

Full-Web current positions require the deployer-provided `VITE_SOLAR_API_BASE_URL`. Pages intentionally has no backend configuration and remains a curated static preview; no official public full-Web backend URL is claimed.

Current production Web releases use the [Vercel build](./vercel-delivery.md). / 当前 Web 生产发布使用 [Vercel 构建](./vercel-delivery.md)。
