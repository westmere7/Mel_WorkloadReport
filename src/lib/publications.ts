import type { AssetLine, PublicationFile, PublicationInfo, StandalonePublication, Task } from '../types'

// ─────────────────────────────────────────────────────────────────────────────
// PublicationShelf's files live in Cloudflare R2 (the RMIT account), served by the read-only
// Worker in workers/publications. A publication is an asset line with PDFs (each a language
// version) — or, for now, an entry in the bucket's manifest.json that's on no task.
// ─────────────────────────────────────────────────────────────────────────────

/** Where the publications Worker serves from. */
export const PUBLICATIONS_URL = (import.meta.env.VITE_PUBLICATIONS_URL as string | undefined) ?? 'https://gcmc-publications.danh-nguyen15.workers.dev'

/** A file in the bucket (pdf/…, covers/…, manifest.json). */
export const pubUrl = (key: string) => `${PUBLICATIONS_URL}/${key}`

/** "10.5 MB" */
export const pubSize = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`

/** The URL that downloads a PDF under a readable name. */
export const pubDownloadUrl = (f: PublicationFile, fallbackName: string) =>
  pubUrl(`${f.file}?download=${encodeURIComponent(f.downloadName || fallbackName)}`)

/** One publication as the page shows it — from a task's asset line, or the bucket's list. */
export interface Publication {
  /** `${taskId}:${lineId}` for a task's, the manifest id otherwise. */
  key: string
  title: string
  info: PublicationInfo
  faUrl: string
  variants: PublicationFile[]
  /** The task it's on (none = added straight to PublicationShelf). */
  task?: { id: string; name: string }
}

/** The year a task's publication is for: its own, else the task's end (or start) year. */
const taskYear = (t: Task) => {
  const d = t.endDate || t.startDate
  const y = d ? Number(String(d).slice(0, 4)) : NaN
  return Number.isFinite(y) ? y : null
}

/** Every task's publications (asset lines with PDFs). */
export function publicationsFromTasks(tasks: Task[]): Publication[] {
  const out: Publication[] = []
  for (const t of tasks)
    for (const l of (t.links?.lines ?? []) as AssetLine[]) {
      if (!l.publications?.length) continue
      out.push({
        key: `${t.id}:${l.id}`,
        title: l.name,
        info: { ...l.publication, year: l.publication?.year !== undefined ? l.publication.year : taskYear(t) },
        faUrl: l.faUrl,
        variants: l.publications,
        task: { id: t.id, name: t.name },
      })
    }
  return out
}

/** Publications added straight to PublicationShelf (its Settings). */
export const publicationsFromSettings = (list: StandalonePublication[]): Publication[] =>
  list.map((p) => ({ key: `pv:${p.id}`, title: p.title, info: p.info, faUrl: p.faUrl, variants: p.variants }))

/** Everything PublicationShelf shows: tasks' and its own — newest year first, undated last. */
export function allPublications(tasks: Task[], standalone: StandalonePublication[]): Publication[] {
  return [...publicationsFromTasks(tasks), ...publicationsFromSettings(standalone)].sort(
    (a, b) => (b.info.year ?? 0) - (a.info.year ?? 0) || a.title.localeCompare(b.title),
  )
}
