import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../data/store'
import { faKey } from './faLinks'
import { shapeOfRatio, tidyVideoTitle, youtubeInfo, youtubeTitle } from './links'
import { DEMO_VIDEOS } from '../data/demoVideos'
import type { StandaloneVideo, Task, VideoCategory, VideoHubPrefs, VideoShape } from '../types'

// ─────────────────────────────────────────────────────────────────────────────
// The Videos Hub's catalogue. Real entries come from tasks: every YouTube video on
// an asset line, carrying that line's FA (final artwork) link so stakeholders can go
// straight to the source files. Read-only — the hub never writes anything.
// Until the team's own videos are in, DEMO videos (data/demoVideos.ts) fill it out.
// ─────────────────────────────────────────────────────────────────────────────

/** Show the demo catalogue alongside real videos. Off: the demo videos now live on
 *  real tasks (distributed v0.17); kept for local testing without data. */
export const SHOW_DEMO_VIDEOS = false

export interface HubVideo {
  /** Unique within the catalogue. */
  key: string
  videoId: string
  title: string
  /** Category NAMES (Settings → Videos Hub order), resolved from the video's ids. */
  categories: string[]
  /** The first category — the one shown on labels. */
  category: string
  description?: string
  /** True when the description is the video's own (a stakeholder's), not YouTube's. */
  customDescription?: boolean
  taskId?: string
  taskName: string
  campaign: string
  squad: string
  /** Upload date (ISO) — when the video was added, else the task's end / start. */
  date: string | null
  people: string[]
  /** Final-artwork link (SharePoint…) — '' when none yet. */
  faUrl: string
  /** Other versions in the FA folder: sizes ("9:16") and lengths ("15s"). */
  sizes: string[]
  /** Vertical, square or landscape — stored when added, else looked up (see useYoutubeSizes); undefined while unknown. */
  shape?: VideoShape
  /** Exact proportions (width ÷ height) — stored when added, else looked up; undefined while unknown (treat as 16:9). */
  ratio?: number
  lengths: string[]
  /** Demo content (not from a task). */
  demo?: boolean
  /** Added straight to the hub (settings.hubVideos) — its id there. */
  standaloneId?: string
  /** On a task: the asset line it's on, and its own id within that line's videos. */
  lineId?: string
  entryId?: string
}

/** "16:9", "6:5", "9:16"… for common proportions; otherwise "1.37:1". */
const COMMON_RATIOS: [number, string][] = [
  [16 / 9, '16:9'], [9 / 16, '9:16'], [4 / 3, '4:3'], [3 / 4, '3:4'], [1, '1:1'], [4 / 5, '4:5'], [5 / 4, '5:4'],
  [6 / 5, '6:5'], [5 / 6, '5:6'], [3 / 2, '3:2'], [2 / 3, '2:3'], [2, '2:1'], [21 / 9, '21:9'],
]
export function ratioLabel(r: number) {
  const hit = COMMON_RATIOS.find(([v]) => Math.abs(r - v) / v < 0.015)
  return hit ? hit[1] : `${r.toFixed(2)}:1`
}

/** The size of the video ITSELF ("16:9", "9:16"…), from its exact proportions — null while unknown. */
export const ownSize = (v: Pick<HubVideo, 'ratio'>): string | null => (v.ratio ? ratioLabel(v.ratio) : null)

/** Every size this video comes in: its own first, then the other versions in the FA folder. */
export const allSizes = (v: Pick<HubVideo, 'ratio' | 'sizes'>): string[] => {
  const own = ownSize(v)
  return own ? [own, ...v.sizes.filter((s) => s !== own)] : v.sizes
}

/** The cover always has at least this many to pick from (fewer videos → all of them). */
export const MIN_COVER_VIDEOS = 3

/** Only landscape (wide) videos can be the cover — a vertical or square one would be cropped to
 *  fit Home's wide cover. A video whose shape isn't known yet counts as landscape. */
export const coverEligible = (v: HubVideo) => !v.shape || v.shape === 'landscape'

/** Can this video be a cover? Every landscape video is, unless unticked — and with
 *  MIN_COVER_VIDEOS or fewer landscape videos, all of them are. */
export function isCoverVideo(v: HubVideo, all: HubVideo[], excluded: string[]) {
  if (!coverEligible(v)) return false
  return all.filter(coverEligible).length <= MIN_COVER_VIDEOS || !excluded.includes(v.key)
}

/**
 * The videos Home's cover picks from: the ticked ones — or all of them if fewer than
 * MIN_COVER_VIDEOS are ticked (e.g. after ticked ones were deleted), so the cover never runs dry.
 */
export function coverPool(all: HubVideo[], excluded: string[]) {
  const wide = all.filter(coverEligible)
  const ticked = wide.filter((v) => isCoverVideo(v, all, excluded))
  if (ticked.length >= Math.min(MIN_COVER_VIDEOS, wide.length)) return ticked
  return wide.length ? wide : all // never run dry
}

/** Where videos saved before categories existed (or whose categories were all removed) go. */
export const UNCATEGORISED = 'Uncategorised'

/**
 * A video's hub title. 'youtube' (default): its YouTube title — stored when the video was
 * added, else looked up (`ytTitles`) — falling back to the asset name. 'asset': the asset
 * line's name (a line with several videos uses each video's own title).
 */
function hubTitle(
  v: { videoId: string; title?: string },
  line: { name: string; videos: unknown[] },
  taskName: string,
  source: VideoHubPrefs['titleSource'],
  ytTitles: Record<string, string>,
): string {
  const yt = v.title ? tidyVideoTitle(v.title) : ytTitles[v.videoId]
  const asset = line.name.trim()
  if (source === 'asset') return line.videos.length > 1 && yt ? yt : asset || yt || taskName
  return yt || asset || taskName
}

export function videosFromTasks(
  tasks: Task[],
  cats: VideoCategory[],
  source: VideoHubPrefs['titleSource'] = 'youtube',
  ytTitles: Record<string, string> = {},
): HubVideo[] {
  const out: HubVideo[] = []
  for (const t of tasks) {
    if (t.draft) continue
    for (const line of t.links?.lines ?? [])
      for (const v of line.videos)
        if (v.provider === 'youtube') {
          const ids = v.categories ?? []
          const names = cats.filter((c) => ids.includes(c.id)).map((c) => c.name)
          if (!names.length) names.push(UNCATEGORISED)
          out.push({
            key: `${t.id}:${line.id}:${v.id}`,
            videoId: v.videoId,
            title: hubTitle(v, line, t.name, source, ytTitles),
            categories: names,
            category: names[0],
            // The stakeholder's own description (set on the video) — else YouTube's, filled in below.
            ...(v.description ? { description: v.description, customDescription: true } : {}),
            taskId: t.id,
            lineId: line.id,
            entryId: v.id,
            taskName: t.name,
            campaign: t.campaign,
            squad: t.squad,
            date: v.addedAt ?? t.endDate ?? t.startDate ?? t.updatedAt.slice(0, 10),
            people: t.people,
            faUrl: line.faUrl,
            sizes: v.sizes ?? [],
            lengths: v.lengths ?? [],
            ...(v.shape ? { shape: v.shape } : {}),
            ...(v.ratio ? { ratio: v.ratio } : {}),
          })
        }
  }
  return out
}

/** Videos added straight to the hub (not on a task). */
export function videosFromHub(list: StandaloneVideo[], cats: VideoCategory[]): HubVideo[] {
  return list.map((v) => {
    const names = cats.filter((c) => v.categories.includes(c.id)).map((c) => c.name)
    if (!names.length) names.push(UNCATEGORISED)
    return {
      key: `hub:${v.id}`,
      videoId: v.videoId,
      title: v.title || 'Untitled video',
      categories: names,
      category: names[0],
      ...(v.description ? { description: v.description, customDescription: true } : {}),
      taskName: '',
      campaign: '',
      squad: '',
      date: v.addedAt,
      people: [],
      faUrl: v.faUrl,
      sizes: v.sizes ?? [],
      lengths: v.lengths ?? [],
      ...(v.shape ? { shape: v.shape } : {}),
      ...(v.ratio ? { ratio: v.ratio } : {}),
      standaloneId: v.id,
    }
  })
}

/** Newest first. */
export const byDate = (a: HubVideo, b: HubVideo) => (b.date ?? '').localeCompare(a.date ?? '')

export function useHubVideos(): HubVideo[] {
  const { tasks, settings } = useStore()
  const cats = settings.videoCategories
  const source = settings.videoHub?.titleSource ?? 'youtube'
  const ytTitles = useYoutubeTitles(tasks, source === 'youtube')
  const list = useMemo(
    () =>
      [...videosFromTasks(tasks, cats, source, ytTitles), ...videosFromHub(settings.hubVideos ?? [], cats), ...(SHOW_DEMO_VIDEOS ? DEMO_VIDEOS : [])].sort(byDate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, cats, source, ytTitles, settings.hubVideos],
  )
  // Videos saved before sizes were kept: their exact proportions, looked up once (this browser).
  // What YouTube says (exact size + its description), looked up once per browser for what's missing.
  const yt = useYoutubeInfo(list)
  return useMemo(
    () =>
      list.map((v) => {
        const info = yt[v.videoId]
        const ratio = v.ratio ?? info?.r
        return {
          ...v,
          ...(ratio ? { ratio, shape: v.shape ?? shapeOfRatio(ratio) } : {}),
          // No description of its own → YouTube's.
          ...(!v.description && info?.d ? { description: info.d } : {}),
        }
      }),
    [list, yt],
  )
}

const YT_INFO_KEY = 'mwr.hub.ytInfo'
type YtInfo = { r?: number; d?: string }

/** Exact proportions and YouTube descriptions for videos that don't carry their own — asked of the
 *  YouTube Data API (through the Worker) once and remembered in this browser. Never written back. */
function useYoutubeInfo(videos: HubVideo[]): Record<string, YtInfo> {
  const [info, setInfo] = useState<Record<string, YtInfo>>(() => {
    try {
      return JSON.parse(localStorage.getItem(YT_INFO_KEY) ?? '{}') as Record<string, YtInfo>
    } catch {
      return {}
    }
  })
  const missing = useMemo(
    () => [...new Set(videos.filter((v) => !v.demo && !info[v.videoId] && (!v.ratio || !v.description)).map((v) => v.videoId))],
    [videos, info],
  )
  const key = missing.join(',')
  useEffect(() => {
    if (!missing.length) return
    let live = true
    void Promise.all(missing.map(async (id) => [id, await youtubeInfo(id)] as const)).then((found) => {
      if (!live) return
      const add: Record<string, YtInfo> = {}
      for (const [id, i] of found) if (i) add[id] = { ...(i.ratio ? { r: i.ratio } : {}), d: i.description }
      if (!Object.keys(add).length) return
      setInfo((prev) => {
        const next = { ...prev, ...add }
        try {
          localStorage.setItem(YT_INFO_KEY, JSON.stringify(next))
        } catch {
          /* storage unavailable — fine, they're asked again next visit */
        }
        return next
      })
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return info
}

const YT_TITLES_KEY = 'mwr.hub.ytTitles'

/** YouTube titles for videos saved without one (added before titles were kept), looked
 *  up once and remembered in this browser — the hub is read-only, so it never writes them back. */
function useYoutubeTitles(tasks: Task[], enabled: boolean): Record<string, string> {
  const [titles, setTitles] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem(YT_TITLES_KEY) ?? '{}') as Record<string, string>
    } catch {
      return {}
    }
  })
  const missing = useMemo(() => {
    if (!enabled) return []
    const ids = new Set<string>()
    for (const t of tasks)
      if (!t.draft)
        for (const l of t.links?.lines ?? [])
          for (const v of l.videos) if (v.provider === 'youtube' && !v.title && !titles[v.videoId]) ids.add(v.videoId)
    return [...ids]
  }, [tasks, enabled, titles])
  const key = missing.join(',')
  useEffect(() => {
    if (!missing.length) return
    let live = true
    void Promise.all(missing.map(async (id) => [id, await youtubeTitle(id)] as const)).then((found) => {
      if (!live) return
      const add = Object.fromEntries(found.filter((f): f is readonly [string, string] => !!f[1]))
      if (!Object.keys(add).length) return
      setTitles((prev) => {
        const next = { ...prev, ...add }
        try {
          localStorage.setItem(YT_TITLES_KEY, JSON.stringify(next))
        } catch {
          /* storage unavailable — fine, they're fetched again next visit */
        }
        return next
      })
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return titles
}

/** Other videos sharing this video's FA link (same folder), in the catalogue. */
export function sameFolder(all: HubVideo[], v: HubVideo): HubVideo[] {
  const k = faKey(v.faUrl)
  return k ? all.filter((x) => x.key !== v.key && faKey(x.faUrl) === k) : []
}
