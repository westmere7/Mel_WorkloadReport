import { useMemo } from 'react'
import { useStore } from '../data/store'
import { faKey } from './faLinks'
import { DEMO_VIDEOS } from '../data/demoVideos'
import type { Task } from '../types'

// ─────────────────────────────────────────────────────────────────────────────
// The Videos Hub's catalogue. Real entries come from tasks: every YouTube video on
// an asset line, carrying that line's FA (final artwork) link so stakeholders can go
// straight to the source files. Read-only — the hub never writes anything.
// Until the team's own videos are in, DEMO videos (data/demoVideos.ts) fill it out.
// ─────────────────────────────────────────────────────────────────────────────

/** Show the demo catalogue alongside real videos. Turn off once real videos are in. */
export const SHOW_DEMO_VIDEOS = true

export interface HubVideo {
  /** Unique within the catalogue. */
  key: string
  videoId: string
  title: string
  category: string
  description?: string
  taskId?: string
  taskName: string
  campaign: string
  squad: string
  /** ISO date the video belongs to (the task's end, else start). */
  date: string | null
  people: string[]
  /** Final-artwork link (SharePoint…) — '' when none yet. */
  faUrl: string
  /** Demo content (not from a task). */
  demo?: boolean
}

/** Category for a task's own videos until the team sets categories. */
export const TASK_VIDEO_CATEGORY = 'Team videos'

export function videosFromTasks(tasks: Task[]): HubVideo[] {
  const out: HubVideo[] = []
  for (const t of tasks) {
    if (t.draft) continue
    for (const line of t.links?.lines ?? [])
      for (const v of line.videos)
        if (v.provider === 'youtube')
          out.push({
            key: `${t.id}:${line.id}:${v.id}`,
            videoId: v.videoId,
            title: line.videos.length > 1 && v.title ? v.title : line.name || v.title || t.name,
            category: TASK_VIDEO_CATEGORY,
            description: t.note || undefined,
            taskId: t.id,
            taskName: t.name,
            campaign: t.campaign,
            squad: t.squad,
            date: t.endDate ?? t.startDate ?? t.updatedAt.slice(0, 10),
            people: t.people,
            faUrl: line.faUrl,
          })
  }
  return out
}

/** Newest first. */
export const byDate = (a: HubVideo, b: HubVideo) => (b.date ?? '').localeCompare(a.date ?? '')

export function useHubVideos(): HubVideo[] {
  const { tasks } = useStore()
  return useMemo(() => [...videosFromTasks(tasks), ...(SHOW_DEMO_VIDEOS ? DEMO_VIDEOS : [])].sort(byDate), [tasks])
}

/** Other videos sharing this video's FA link (same folder), in the catalogue. */
export function sameFolder(all: HubVideo[], v: HubVideo): HubVideo[] {
  const k = faKey(v.faUrl)
  return k ? all.filter((x) => x.key !== v.key && faKey(x.faUrl) === k) : []
}
