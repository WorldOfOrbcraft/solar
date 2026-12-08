import { useEffect, useState } from 'react'
import { SOLAR_PACK_MANIFEST_URL } from '../../content/solarPack'
import { useI18n } from '../../i18n/context'
import '../reference/reference.css'

type PackFile = { path: string; format: string; bytes: number; sha256: string }
type PackManifest = {
  files?: PackFile[]
  reviewed?: { batch: string; events: number; facts: number; features: number; gaps: number }
  contentPackDigest: string
  entities: number; relations: number; events: number; frames: number; ephemerides: number
}

const DESCRIPTIONS: Record<string, { en: string; zh: string }> = {
  'packs/solar.json': { en: 'Complete Orbcraft content pack: bodies, missions, events, frames, SPK ephemeris references, claims and sources.', zh: '完整 Orbcraft 内容包：天体、任务、事件、坐标框架、SPK 星历引用、断言与来源。' },
  'packs/solar-events.csv': { en: 'Reviewed mission and discovery events (UTC day), each with the source URL and quoted text.', zh: '审定后的任务与发现事件（UTC 日期），每条附来源链接与原文引述。' },
  'packs/solar-facts.csv': { en: 'Reviewed physical and orbital parameters with printed uncertainty, unit, epoch and source.', zh: '审定后的物理与轨道参数，含出处给出的不确定度、单位、历元与来源。' },
  'packs/solar-features.csv': { en: 'IAU-approved surface features with planetocentric/planetographic coordinates as printed by the Gazetteer (east-positive).', zh: 'IAU 批准的地表地名，坐标取自行星地名辞典页面默认坐标系（统一为东经为正）。' },
}

const formatBytes = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(2)} MiB` : `${(bytes / 1024).toFixed(1)} KiB`

/** Downloadable data with published byte lengths and SHA-256 checksums. */
export function DataWorkspace() {
  const { language, t } = useI18n()
  const zh = language === 'zh'
  const [manifest, setManifest] = useState<PackManifest | null>()
  useEffect(() => {
    const controller = new AbortController()
    fetch(SOLAR_PACK_MANIFEST_URL, { signal: controller.signal })
      .then(response => response.ok ? response.json() as Promise<PackManifest> : Promise.reject(new Error(String(response.status))))
      .then(setManifest, () => { if (!controller.signal.aborted) setManifest(null) })
    return () => controller.abort()
  }, [])

  return <div className="workspace-page timeline-workspace data-workspace">
    <header className="timeline-header">
      <div>
        <h1>{zh ? '数据下载' : 'Data downloads'}</h1>
        <p>{zh ? '本站内容数据的公开文件。下载后可用 SHA-256 校验和核对文件完整性，例如 ' : 'Public files behind the site’s content. Verify a download against its SHA-256 checksum, for example with '}<code>sha256sum solar.json</code>{zh ? '（Windows：' : ' (Windows: '}<code>certutil -hashfile solar.json SHA256</code>{zh ? '）。' : ').'}</p>
      </div>
    </header>
    {manifest === undefined && <p role="status">{t('loading')}</p>}
    {manifest === null && <p role="alert">{zh ? '无法读取数据清单。' : 'The data manifest could not be loaded.'}</p>}
    {manifest && <>
      <section className="data-files" aria-label={zh ? '文件列表' : 'Files'}>
        {(manifest.files ?? []).map(file => {
          const name = file.path.split('/').at(-1)
          return <article key={file.path} className="glass-panel" style={{ padding: 'clamp(12px, 2.2vw, 20px)' }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem' }}><a href={`${import.meta.env.BASE_URL}${file.path}`} download={name}>{name}</a></h2>
            <p style={{ margin: '.4rem 0' }}>{DESCRIPTIONS[file.path]?.[language] ?? file.format}</p>
            <dl className="data-meta">
              <dt>{zh ? '格式' : 'Format'}</dt><dd>{file.format}</dd>
              <dt>{zh ? '大小' : 'Size'}</dt><dd><data value={file.bytes}>{formatBytes(file.bytes)}</data> ({file.bytes.toLocaleString(language)} {zh ? '字节' : 'bytes'})</dd>
              <dt>SHA-256</dt><dd><code>{file.sha256}</code></dd>
            </dl>
          </article>
        })}
        <article className="glass-panel" style={{ padding: 'clamp(12px, 2.2vw, 20px)' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}><a href={SOLAR_PACK_MANIFEST_URL} download="solar.manifest.json">solar.manifest.json</a></h2>
          <p style={{ margin: '.4rem 0' }}>{zh ? '本清单：上面的文件长度与校验和、内容包摘要和计数。' : 'This manifest: the lengths and checksums above, the content-pack digest and counts.'}</p>
          <dl className="data-meta">
            <dt>{zh ? '内容包摘要' : 'Content-pack digest'}</dt><dd><code>{manifest.contentPackDigest}</code></dd>
            <dt>{zh ? '计数' : 'Counts'}</dt><dd>{zh
              ? `${manifest.entities} 个实体 · ${manifest.relations} 条关系 · ${manifest.events} 个事件 · ${manifest.frames} 个坐标框架 · ${manifest.ephemerides} 个 SPK 引用`
              : `${manifest.entities} entities · ${manifest.relations} relations · ${manifest.events} events · ${manifest.frames} frames · ${manifest.ephemerides} SPK references`}</dd>
            {manifest.reviewed && <><dt>{zh ? '审定批次' : 'Review batch'}</dt><dd>{manifest.reviewed.batch}: {zh
              ? `${manifest.reviewed.events} 个事件、${manifest.reviewed.facts} 个参数、${manifest.reviewed.features} 个地名经独立复核；${manifest.reviewed.gaps} 项因无法核实而未收录`
              : `${manifest.reviewed.events} events, ${manifest.reviewed.facts} parameters and ${manifest.reviewed.features} features independently re-checked; ${manifest.reviewed.gaps} items left out as unverifiable`}</dd></>}
          </dl>
        </article>
      </section>
      <p className="fine-print" style={{ marginTop: 16 }}>{zh
        ? '每条记录保留原始来源链接和原文引述。数据来源与许可见“关于”页及仓库 DATA_SOURCES 文档；NASA/JPL 数据为美国政府作品，IAU 地名辞典由 USGS 维护。'
        : 'Every record keeps its source link and quoted text. See the About page and the repository DATA_SOURCES document for sources and licences; NASA/JPL data are US Government works and the IAU Gazetteer is maintained by USGS.'}</p>
    </>}
  </div>
}
