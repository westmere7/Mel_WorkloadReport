import type { AssetLine, PublicationFile, PublicationInfo, ShowcaseVideo, TaskImage, TaskLinks, VideoShape } from '../types'

// ─────────────────────────────────────────────────────────────────────────────
// A task's ASSET LINES: each deliverable's name, its FA (final artwork) link — where
// it really lives, SharePoint / OneDrive / Drive… — and its demo: uploaded images or
// YouTube / Vimeo links (videos are never uploaded). The app keeps verified links,
// never the artwork. Everything is checked BEFORE it can be saved:
//   · FA links must be a well-formed http(s) URL with a real host name;
//   · videos must be a recognised YouTube / Vimeo link AND the video must exist
//     (checked against the provider — see verifyVideo).
// ─────────────────────────────────────────────────────────────────────────────

export const EMPTY_LINKS: TaskLinks = { lines: [] }
export const MAX_LINES = 30
export const MAX_VIDEOS_PER_LINE = 5
/** Id of the line that gathers a task's demo images not on any line (older tasks). */
export const LOOSE_LINE_ID = 'loose-images'

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)

const isVideo = (v: unknown): v is ShowcaseVideo => {
  const x = v as ShowcaseVideo | null
  return !!x && typeof x.url === 'string' && (x.provider === 'youtube' || x.provider === 'vimeo') && !!x.videoId
}

const isPubFile = (p: unknown): p is PublicationFile => {
  const x = p as PublicationFile | null
  return !!x && typeof x.id === 'string' && typeof x.file === 'string' && /^pdf\//.test(x.file) && typeof x.cover === 'string'
}
const cleanPubFile = (p: PublicationFile): PublicationFile => ({
  id: p.id,
  language: typeof p.language === 'string' && p.language.trim() ? p.language.trim() : 'English',
  file: p.file,
  cover: p.cover,
  pages: typeof p.pages === 'number' && p.pages > 0 ? p.pages : 0,
  bytes: typeof p.bytes === 'number' && p.bytes > 0 ? p.bytes : 0,
  ...(typeof p.downloadName === 'string' && p.downloadName ? { downloadName: p.downloadName } : {}),
  ...(typeof p.addedAt === 'string' && p.addedAt ? { addedAt: p.addedAt } : {}),
})
const cleanPubInfo = (raw: unknown): PublicationInfo | undefined => {
  const r = (raw ?? null) as PublicationInfo | null
  if (!r || typeof r !== 'object') return undefined
  const out: PublicationInfo = {}
  if (typeof r.description === 'string' && r.description.trim()) out.description = r.description.trim()
  if (typeof r.year === 'number' && r.year > 1900 && r.year < 3000) out.year = Math.round(r.year)
  else if (r.year === null) out.year = null
  if (typeof r.audience === 'string' && r.audience.trim()) out.audience = r.audience.trim()
  if (Array.isArray(r.categories)) {
    const cats = r.categories.filter((x): x is string => typeof x === 'string' && !!x)
    if (cats.length) out.categories = [...new Set(cats)]
  }
  if (Array.isArray(r.otherLanguages)) {
    const langs = r.otherLanguages.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim())
    if (langs.length) out.otherLanguages = [...new Set(langs)]
  }
  return Object.keys(out).length ? out : undefined
}

/** Tolerant reader for the stored jsonb (null, partial, or the short-lived
 *  `{ assets, videos }` shape — each old asset link becomes a line). */
export function normalizeLinks(raw: unknown): TaskLinks {
  const r = (raw ?? {}) as { lines?: unknown; assets?: unknown; videos?: unknown }
  const lines: AssetLine[] = Array.isArray(r.lines)
    ? (r.lines as Partial<AssetLine>[])
        .filter((l) => !!l && typeof l === 'object')
        .map((l) => ({
          id: typeof l.id === 'string' && l.id ? l.id : newId(),
          name: typeof l.name === 'string' ? l.name : '',
          faUrl: typeof l.faUrl === 'string' ? l.faUrl : '',
          imageIds: Array.isArray(l.imageIds) ? l.imageIds.filter((x): x is string => typeof x === 'string') : [],
          videos: Array.isArray(l.videos) ? l.videos.filter(isVideo) : [],
          // PDFs (PublicationShelf) — kept, or a save would drop them.
          ...(Array.isArray(l.publications) && l.publications.some(isPubFile) ? { publications: l.publications.filter(isPubFile).map(cleanPubFile) } : {}),
          ...(cleanPubInfo(l.publication) ? { publication: cleanPubInfo(l.publication) } : {}),
        }))
    : []
  if (Array.isArray(r.assets))
    for (const a of r.assets as { url?: unknown; label?: unknown }[])
      if (a && typeof a.url === 'string')
        lines.push({ id: newId(), name: typeof a.label === 'string' ? a.label : labelFromUrl(a.url), faUrl: a.url, imageIds: [], videos: [] })
  if (Array.isArray(r.videos) && r.videos.some(isVideo))
    lines.push({ id: newId(), name: 'Videos', faUrl: '', imageIds: [], videos: r.videos.filter(isVideo) })
  return { lines }
}

const nameKey = (s: string) => s.trim().toLowerCase()

/** "Asset n" for the line at `index` — its own number when free, else the next free one. */
export function autoAssetName(lines: AssetLine[], index: number, exceptId?: string): string {
  const taken = new Set(lines.filter((l) => l.id !== exceptId).map((l) => nameKey(l.name)))
  let n = index + 1
  while (taken.has(nameKey(`Asset ${n}`))) n++
  return `Asset ${n}`
}

/** A new line, already named "Asset n" (renamable). */
export const newLine = (lines: AssetLine[]): AssetLine => ({ id: newId(), name: autoAssetName(lines, lines.length), faUrl: '', imageIds: [], videos: [] })

/** Lowercased names used by more than one line (a task's line names must be unique). */
export function duplicateNames(lines: AssetLine[]): Set<string> {
  const seen = new Set<string>()
  const dup = new Set<string>()
  for (const l of lines) {
    const k = nameKey(l.name)
    if (!k) continue
    if (seen.has(k)) dup.add(k)
    seen.add(k)
  }
  return dup
}

/**
 * The lines as shown: dangling image ids dropped, and any of the task's images on NO
 * line gathered into one "Demo images" line (tasks from before lines existed). The
 * id is fixed, so opening such a task is never a change in itself.
 */
export function withLooseImages(lines: AssetLine[], images: TaskImage[]): AssetLine[] {
  const have = new Set(images.map((i) => i.id))
  const clean = lines.map((l) => (l.imageIds.every((id) => have.has(id)) ? l : { ...l, imageIds: l.imageIds.filter((id) => have.has(id)) }))
  const used = new Set(clean.flatMap((l) => l.imageIds))
  const loose = images.filter((i) => !used.has(i.id)).map((i) => i.id)
  if (!loose.length) return clean
  const existing = clean.find((l) => l.id === LOOSE_LINE_ID)
  if (existing) return clean.map((l) => (l === existing ? { ...l, imageIds: [...l.imageIds, ...loose] } : l))
  return [...clean, { id: LOOSE_LINE_ID, name: 'Demo images', faUrl: '', imageIds: loose, videos: [] }]
}

export const lineIsEmpty = (l: AssetLine) => !l.name.trim() && !l.faUrl.trim() && !l.imageIds.length && !l.videos.length && !l.publications?.length

/** Why these lines can't be saved yet (empty = fine). Blank lines are ignored — they're dropped on save. */
export function lineProblems(lines: AssetLine[]): string[] {
  const out: string[] = []
  lines.forEach((l, i) => {
    if (lineIsEmpty(l)) return
    const who = l.name.trim() ? `“${l.name.trim()}”` : `Asset line ${i + 1}`
    if (!l.name.trim()) out.push(`${who} needs a name.`)
    if (l.faUrl.trim()) {
      const c = checkAssetUrl(l.faUrl)
      if (!c.ok) out.push(`${who}: FA link — ${c.reason}`)
    }
    const bare = l.videos.filter((v) => !v.categories?.length).length
    if (bare) out.push(`${who}: pick a VideoView category for ${bare === 1 && l.videos.length === 1 ? 'its video' : bare === 1 ? '1 video' : `${bare} videos`}.`)
  })
  for (const k of duplicateNames(lines.filter((l) => !lineIsEmpty(l)))) {
    const name = lines.find((l) => nameKey(l.name) === k)!.name.trim()
    out.push(`“${name}” is used by more than one line — give each asset its own name.`)
  }
  return out
}

/** The lines as saved: blank ones dropped, names trimmed, FA links normalised. */
export function cleanLines(lines: AssetLine[]): AssetLine[] {
  return lines
    .filter((l) => !lineIsEmpty(l))
    .map((l) => {
      const c = l.faUrl.trim() ? checkAssetUrl(l.faUrl) : null
      return { ...l, name: l.name.trim(), faUrl: c?.ok ? c.url : l.faUrl.trim() }
    })
}

/** Stable text form of the lines, for "has anything changed" checks. */
export const linesSignature = (lines: AssetLine[]) =>
  lines.map((l) =>
    [
      l.id,
      l.name.trim(),
      l.faUrl.trim(),
      l.imageIds.join(','),
      // Title and upload date count too (both can be edited from VideoView settings).
      l.videos.map((v) => `${v.provider}:${v.videoId}:${(v.categories ?? []).join('+')}:${(v.sizes ?? []).join('+')}:${(v.lengths ?? []).join('+')}:${v.title ?? ''}:${v.addedAt ?? ''}:${v.description ?? ''}`).join(','),
      // PDFs and the publication's details count as changes too.
      (l.publications ?? []).map((p) => `${p.id}:${p.language}`).join(','),
      JSON.stringify(l.publication ?? null),
    ].join('|'),
  )

// ── Asset links ─────────────────────────────────────────────────────────────

/** Where an asset link points, for a small badge (recognised hosts only). */
export function linkHost(url: string): string {
  try {
    const h = new URL(url).hostname.toLowerCase()
    if (h.endsWith('sharepoint.com')) return h.includes('-my.') ? 'OneDrive' : 'SharePoint'
    if (h === '1drv.ms' || h.endsWith('onedrive.live.com')) return 'OneDrive'
    if (h.endsWith('drive.google.com') || h.endsWith('docs.google.com')) return 'Google Drive'
    if (h.endsWith('dropbox.com')) return 'Dropbox'
    if (h.endsWith('box.com')) return 'Box'
    if (h.endsWith('frame.io')) return 'Frame.io'
    if (h.endsWith('figma.com')) return 'Figma'
    if (h.endsWith('canva.com')) return 'Canva'
    if (h.endsWith('monday.com')) return 'monday.com'
    if (h.endsWith('youtube.com') || h === 'youtu.be') return 'YouTube'
    if (h.endsWith('vimeo.com')) return 'Vimeo'
    return h.replace(/^www\./, '')
  } catch {
    return ''
  }
}

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** SharePoint shows its default library ("Shared Documents") as "Documents". */
const spLibrary = (s: string) => (/^shared documents$/i.test(s) ? 'Documents' : s)

/**
 * SharePoint links name the folder in the URL, not on the page we can't read (it needs a
 * sign-in): a folder view carries it in ?id= (or the older ?RootFolder=), a file in ?file=,
 * and a bare library view (…/Shared Documents/Forms/AllItems.aspx) is the library itself.
 * Sharing links (/:f:/s/Site/<token>) hide it — those give the site. null = not SharePoint.
 */
function sharePointLabel(u: URL): string | null {
  if (!u.hostname.toLowerCase().endsWith('sharepoint.com')) return null
  const q = (k: string) => {
    for (const [key, v] of u.searchParams) if (key.toLowerCase() === k) return v
    return ''
  }
  const file = q('file')
  if (file) return file
  const segs = u.pathname.split('/').filter(Boolean).map(safeDecode)
  const site = segs[0] === 'sites' || segs[0] === 'teams' ? segs[1] : ''
  const folder = (q('id') || q('rootfolder')).split('/').filter(Boolean)
  if (folder.length) {
    // "/sites/Design2026/Shared Documents" alone → the library; deeper → the last folder.
    const atLibrary = folder.length <= 3 && (folder[0] === 'sites' || folder[0] === 'teams')
    const last = folder[folder.length - 1]
    return atLibrary ? [site, spLibrary(last)].filter(Boolean).join(' · ') : last
  }
  // A library / list view page: …/<Library>/Forms/AllItems.aspx
  const forms = segs.findIndex((s) => s.toLowerCase() === 'forms')
  if (forms > 0 && /\.aspx$/i.test(segs[segs.length - 1] ?? '')) return [site, spLibrary(segs[forms - 1])].filter(Boolean).join(' · ')
  // Sharing link: /:f:/s/<Site>/<token> (f folder, w Word, p PowerPoint, x Excel, b PDF…)
  const kind = /^:([a-z]):$/i.exec(segs[0] ?? '')?.[1]?.toLowerCase()
  if (kind) {
    const s = segs[1] === 's' || segs[1] === 't' ? segs[2] : ''
    const what = kind === 'f' ? 'Folder' : 'File'
    return s ? `${what} in ${s}` : `Shared ${what.toLowerCase()}`
  }
  // Plain path to a file or folder: last segment that isn't a .aspx page.
  const last = segs.filter((s) => !/\.aspx$/i.test(s)).pop()
  return last ? spLibrary(last) : site || null
}

/** A readable default name from a URL: the last meaningful path segment, else the host. */
export function labelFromUrl(url: string): string {
  try {
    const u = new URL(url)
    const sp = sharePointLabel(u)
    if (sp) return sp
    const segs = u.pathname.split('/').filter(Boolean).map(safeDecode)
    // SharePoint sharing links (/:f:/s/…/<token>) end in an opaque token — skip those.
    const meaningful = segs.filter((s) => !/^:[a-z]:$/i.test(s) && !/^[A-Za-z0-9_-]{20,}$/.test(s))
    const last = meaningful[meaningful.length - 1]
    return (last && last.length <= 80 ? last.replace(/[-_]+/g, ' ') : '') || linkHost(url) || url
  } catch {
    return url
  }
}

export type LinkCheck = { ok: true; url: string } | { ok: false; reason: string }

/**
 * Is this a usable link? Must be http(s), with a dotted host name (or localhost),
 * no spaces. A missing scheme is added ("sharepoint.com/…" → https://…).
 */
export function checkAssetUrl(input: string): LinkCheck {
  const raw = input.trim()
  if (!raw) return { ok: false, reason: 'Paste a link.' }
  if (/\s/.test(raw)) return { ok: false, reason: 'A link can’t contain spaces.' }
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`
  let u: URL
  try {
    u = new URL(withScheme)
  } catch {
    return { ok: false, reason: 'That isn’t a valid link.' }
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'Only web links (https://…) can be added.' }
  const host = u.hostname
  if (!host || (!host.includes('.') && host !== 'localhost')) return { ok: false, reason: 'That link has no valid site name.' }
  if (/\.$/.test(host) || /^\.|\.\./.test(host)) return { ok: false, reason: 'That link has no valid site name.' }
  return { ok: true, url: u.toString() }
}

// ── Showcase videos ─────────────────────────────────────────────────────────

export type VideoParse = { ok: true; provider: 'youtube' | 'vimeo'; videoId: string; url: string } | { ok: false; reason: string }

/** Recognise a YouTube or Vimeo link and pull out the video id. */
export function parseVideoUrl(input: string): VideoParse {
  const base = checkAssetUrl(input)
  if (!base.ok) return base
  const u = new URL(base.url)
  const h = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '')
  const YT_ID = /^[A-Za-z0-9_-]{11}$/
  if (h === 'youtu.be') {
    const id = u.pathname.split('/')[1] ?? ''
    return YT_ID.test(id) ? { ok: true, provider: 'youtube', videoId: id, url: base.url } : { ok: false, reason: 'That YouTube link has no video id.' }
  }
  if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v')
    if (v && YT_ID.test(v)) return { ok: true, provider: 'youtube', videoId: v, url: base.url }
    const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/)
    if (m) return { ok: true, provider: 'youtube', videoId: m[1], url: base.url }
    return { ok: false, reason: 'That YouTube link doesn’t point to a video.' }
  }
  if (h === 'vimeo.com' || h === 'player.vimeo.com') {
    const m = u.pathname.match(/\/(?:video\/)?(\d{5,})/)
    return m ? { ok: true, provider: 'vimeo', videoId: m[1], url: base.url } : { ok: false, reason: 'That Vimeo link doesn’t point to a video.' }
  }
  return { ok: false, reason: 'Only YouTube and Vimeo videos can be added here.' }
}

/** Thumbnail URL: YouTube's is derived from the id; Vimeo's was stored at verification
 *  (from Vimeo's own oEmbed answer — no third-party thumbnail service). */
export function videoThumb(v: Pick<ShowcaseVideo, 'provider' | 'videoId' | 'thumb'>): string | null {
  return v.provider === 'youtube' ? `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg` : (v.thumb ?? null)
}

export function videoWatchUrl(v: Pick<ShowcaseVideo, 'provider' | 'videoId'>): string {
  return v.provider === 'youtube' ? `https://www.youtube.com/watch?v=${v.videoId}` : `https://vimeo.com/${v.videoId}`
}

/**
 * Check the video really exists before it can be added.
 *  · YouTube: load its thumbnail. A missing / private / deleted video serves YouTube's
 *    120×90 placeholder instead of a real 480×360 frame — the only browser-side check
 *    that needs no API key (YouTube's oEmbed sends no CORS headers).
 *  · Vimeo: its oEmbed endpoint (CORS-enabled) answers 404 for a missing or private video.
 */
/** YouTube's own title for a video (public oEmbed; no key) — tidied, or undefined if unreachable. */
export async function youtubeTitle(videoId: string): Promise<string | undefined> {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`)
    if (!res.ok) return undefined
    const j = (await res.json()) as { title?: string }
    return j.title ? tidyVideoTitle(j.title) : undefined
  } catch {
    return undefined
  }
}

/**
 * A YouTube video's shape. YouTube's oEmbed answer for the SHORTS form of the link reports the
 * player's real proportions — 113×200 for a vertical video, 200×113 for a wide one (the plain
 * watch-link form always answers roughly 16:9, so it can't tell). Undefined if unreachable.
 */
export async function youtubeShape(videoId: string): Promise<VideoShape | undefined> {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/shorts/${videoId}`)}&format=json`)
    if (!res.ok) return undefined
    const j = (await res.json()) as { width?: number; height?: number }
    return j.width && j.height ? (j.height > j.width ? 'vertical' : 'landscape') : undefined
  } catch {
    return undefined
  }
}

/** Shape from exact proportions (width ÷ height): within ~10% of square counts as square. */
export const shapeOfRatio = (r: number): VideoShape => (r < 0.9 ? 'vertical' : r > 1.1 ? 'landscape' : 'square')

/** A usable stored ratio (a positive number in a sane range), else undefined. */
export const cleanRatio = (r: unknown): number | undefined => (typeof r === 'number' && Number.isFinite(r) && r > 0.2 && r < 5 ? Math.round(r * 1000) / 1000 : undefined)

/**
 * A YouTube video's exact proportions (width ÷ height), from the official YouTube Data API via
 * the publications Worker (GET /yt — the API key stays in the Worker). Undefined if unreachable.
 */
export async function youtubeRatio(videoId: string): Promise<number | undefined> {
  return (await youtubeInfo(videoId))?.ratio
}

/**
 * What the official YouTube Data API says about a video (through the Worker): its exact proportions,
 * its YouTube description (tidied — hashtag lines dropped) and when it was published.
 */
export async function youtubeInfo(videoId: string): Promise<{ ratio?: number; description: string; publishedAt?: string } | undefined> {
  try {
    const base = (import.meta.env.VITE_PUBLICATIONS_URL as string | undefined) ?? 'https://gcmc-publications.danh-nguyen15.workers.dev'
    const res = await fetch(`${base}/yt?id=${encodeURIComponent(videoId)}`)
    if (!res.ok) return undefined
    const j = (await res.json()) as { width?: number; height?: number; description?: string; publishedAt?: string }
    return {
      ratio: j.width && j.height ? cleanRatio(j.width / j.height) : undefined,
      description: tidyYoutubeDescription(j.description ?? ''),
      ...(j.publishedAt ? { publishedAt: j.publishedAt.slice(0, 10) } : {}),
    }
  } catch {
    return undefined
  }
}

/** A YouTube description, tidied for VideoView: no hashtag-only lines, no runs of blank lines. */
export const tidyYoutubeDescription = (d: string) =>
  d
    .split('\n')
    .filter((l) => !/^\s*(#[\p{L}\p{N}_]+\s*)+$/u.test(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

/** Drops a trailing channel tag ("… | RMIT University") and doubled spaces. */
export const tidyVideoTitle = (t: string) =>
  t
    .replace(/\s*\|\s*RMIT University\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim()

export async function verifyVideo(
  p: { provider: 'youtube' | 'vimeo'; videoId: string; url: string },
): Promise<{ ok: true; title?: string; thumb?: string; shape?: VideoShape; ratio?: number } | { ok: false; reason: string }> {
  if (p.provider === 'youtube') {
    const ok = await new Promise<boolean>((resolve) => {
      const img = new Image()
      const t = window.setTimeout(() => resolve(false), 8000)
      img.onload = () => {
        window.clearTimeout(t)
        resolve(img.naturalWidth > 120)
      }
      img.onerror = () => {
        window.clearTimeout(t)
        resolve(false)
      }
      img.src = `https://i.ytimg.com/vi/${p.videoId}/hqdefault.jpg`
    })
    if (!ok) return { ok: false, reason: 'YouTube has no public video at that link (deleted, private or mistyped?).' }
    // Its title is kept with the video (the Videos Hub's default name for it); unlisted videos have one too.
    // So are its exact proportions (the player is sized to them — no black bars) and its shape.
    const [title, ratio] = await Promise.all([youtubeTitle(p.videoId), youtubeRatio(p.videoId)])
    const shape = ratio ? shapeOfRatio(ratio) : await youtubeShape(p.videoId)
    return { ok: true, title, ...(shape ? { shape } : {}), ...(ratio ? { ratio } : {}) }
  }
  try {
    const res = await fetch(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(`https://vimeo.com/${p.videoId}`)}`)
    if (!res.ok) return { ok: false, reason: 'Vimeo has no public video at that link (deleted, private or mistyped?).' }
    const j = (await res.json()) as { title?: string; thumbnail_url?: string; width?: number; height?: number }
    const ratio = j.width && j.height ? cleanRatio(j.width / j.height) : undefined
    return { ok: true, title: j.title, thumb: j.thumbnail_url, ...(ratio ? { ratio, shape: shapeOfRatio(ratio) } : {}) }
  } catch {
    return { ok: false, reason: 'Couldn’t reach Vimeo to check that video — try again.' }
  }
}

export function makeVideo(
  p: { provider: 'youtube' | 'vimeo'; videoId: string; url: string },
  extra: { title?: string; thumb?: string; categories?: string[]; sizes?: string[]; lengths?: string[]; shape?: VideoShape; ratio?: number } = {},
): ShowcaseVideo {
  return {
    id: newId(),
    url: p.url,
    provider: p.provider,
    videoId: p.videoId,
    ...(extra.title ? { title: extra.title } : {}),
    ...(extra.thumb ? { thumb: extra.thumb } : {}),
    categories: [...(extra.categories ?? [])],
    ...(extra.sizes?.length ? { sizes: [...extra.sizes] } : {}),
    ...(extra.lengths?.length ? { lengths: [...extra.lengths] } : {}),
    ...(extra.shape ? { shape: extra.shape } : {}),
    ...(extra.ratio ? { ratio: extra.ratio } : {}),
    addedAt: localToday(),
  }
}

/** Today as YYYY-MM-DD in local time (a video's "upload date" in the hub). */
function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
