# 数据来源与许可

[English](./DATA_SOURCES.md)

Solar Atlas 源代码采用 MIT 许可（[LICENSE](../LICENSE)），数据沿用发布机构的条款。`public/packs/solar.json` 与 CSV 下载中的每个审定数值都带有来源链接和原文引述，不依赖本页也能逐条追溯。

## 运行时与内容包使用的科学数据

| 来源 | 本站用途 | 条款 |
| --- | --- | --- |
| NASA/JPL 太阳系动力学组：行星物理参数、行星近似轨道根数、天文常数、卫星物理参数与平根数（`ssd.jpl.nasa.gov`） | 内容包与对比页中的审定天体参数 | 美国政府作品，在美国不受版权保护；署名 NASA/JPL-Caltech。 |
| NASA/JPL 小天体数据库及 SBDB API | 小天体参数（轨道根数以全精度连同历元重新读取）、SBDB 协方差示例、Borisov 圆锥轨道参照 | 同上。 |
| NASA/JPL HORIZONS | Borisov 与小行星包的冻结状态/不确定度参照 | 同上。 |
| NASA NAIF SPICE 内核（DE440、卫星与航天器 SPK、PCK00011） | 星历、天体半径与姿态；内容包中的 SPK `EphemerisRef` | 美国政府作品；SPK 文件按原字节提供并附 SHA-256。 |
| NASA NSSDC 事实表与任务页 | 任务日期与天体参数 | 美国政府作品。 |
| NASA Science 与 NASA History 页面 | 任务与发现日期，作为各事件证据中的引述 | 美国政府作品；不复制图片。 |
| IAU 行星地名辞典（USGS Astrogeology 维护） | 地表地名、中心坐标（页面默认控制网与坐标系，统一换算为东经为正）与直径 | USGS 数据属公有领域，地名由 IAU 批准。本站中文地名为编辑译名，并非 IAU 数值。 |
| Orbcraft 太阳系目录（`@dajiaohuang/orbcraft/solar/catalog`，由上列 JPL 内核、gm_de440 和 SBDB 构建） | 每个自然天体在 2026-01-01 TDB 的一个 SPK 状态及 GM，转为回退椭圆（[轨道回退](./orbit-fallbacks.md)） | 与其读取的 JPL 来源相同；目录代码为 MIT。 |
| 小行星中心 MPCORB | 小行星目录（独立版本化数据集） | 注明 MPC 即可自由使用。 |
| ESA Gaia DR3 | 星场与 Gaia 协方差实验 | ESA/Gaia/DPAC，CC BY-SA 3.0 IGO。 |
| IERS 地球定向参数（finals2000A） | 地面观测与日食示例 | 引用 IERS 即可自由使用。 |
| ESA、JAXA、CNSA、ISRO 任务页 | 任务事件日期 | 仅作带链接的简短引述以便核对，页面版权归各机构；不复制图片或长篇文字。 |
| DOI 注册论文 | 以论文为首发出处的日期或参数 | 带引用的简短引述。 |

## 第三方软件

| 包 | 许可 |
| --- | --- |
| @dajiaohuang/orbcraft（上游 GitHub release tarball；版本以 `package.json` 与 `bun.lock` 为准） | MIT |
| React、React DOM、Three.js、procedural-planets、Vite | MIT |
| GoFA v1.19.1 及 SOFA 例程（后端） | MIT 与 SOFA 条款，见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) |
| playwright-core（仅用于开发测量脚本，不随站点发布） | Apache-2.0 |

## 2026-12-08 审定批次

审定流程、各包计数与剩余缺口见 [content-review-20261208.md](./content-review-20261208.md)。
