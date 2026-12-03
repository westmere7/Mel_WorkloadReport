import { useMemo } from 'react'
import { useStore } from '../data/store'
import { checkAssetUrl, labelFromUrl } from './links'
import type { AssetLine, Task } from '../types'

// ─────────────────────────────────────────────────────────────────────────────
// FA links SHARED between asset lines — in one task or across tasks (several videos
// cut from one final-artwork folder). Lines still each store the plain URL; this
// module only finds where a link is already used, so the FA field can offer it again,
// the views can say "shared with…", and a moved folder can be re-pointed everywhere.
// ─────────────────────────────────────────────────────────────────────────────

/** One asset line, on a saved task, that points at an FA link. */
export interface FaUse {
  taskId: string
  taskName: string
  lineId: string
  assetName: string
  url: string
}

/** Comparison key for an FA link: the normalised URL without a trailing slash. */
export function faKey(url: string): string {
  const c = url.trim() ? checkAssetUrl(url) : null
  return c?.ok ? c.url.replace(/\/+$/, '') : ''
}

/** Every saved FA link use across all tasks (drafts included). */
export function collectFaUses(tasks: Task[]): FaUse[] {
  const out: FaUse[] = []
  for (const t of tasks)
    for (const l of t.links?.lines ?? [])
      if (faKey(l.faUrl)) out.push({ taskId: t.id, taskName: t.name, lineId: l.id, assetName: l.name, url: l.faUrl })
  return out
}

export function useFaUses(): FaUse[] {
  const { tasks } = useStore()
  return useMemo(() => collectFaUses(tasks), [tasks])
}

/** Where a link is used besides one line: `here` = other lines of this task (as being
 *  edited), `elsewhere` = lines on other saved tasks. */
export interface FaSharing {
  here: string[]
  elsewhere: FaUse[]
}

/**
 * Where `url` is used apart from `lineId`. `taskId` + `localLines` describe the task as
 * it stands in the form (its saved lines are ignored — the form's copy wins).
 */
export function sharingOf(uses: FaUse[], url: string, ctx: { taskId?: string; localLines: AssetLine[]; lineId?: string }): FaSharing {
  const key = faKey(url)
  if (!key) return { here: [], elsewhere: [] }
  return {
    here: ctx.localLines.filter((l) => l.id !== ctx.lineId && faKey(l.faUrl) === key).map((l) => l.name.trim() || 'Untitled asset'),
    elsewhere: uses.filter((u) => u.taskId !== ctx.taskId && faKey(u.url) === key),
  }
}

const readable = (url: string) => {
  try {
    return decodeURIComponent(url).toLowerCase()
  } catch {
    return url.toLowerCase()
  }
}

export interface FaSuggestion {
  key: string
  url: string
  /** A readable name for the link (its folder / file name). */
  label: string
  here: string[]
  elsewhere: FaUse[]
}

/**
 * FA links worth offering in a line's FA field: this task's other lines first, then the
 * links used most across other tasks. `query` narrows by URL, task or asset name.
 */
export function faSuggestions(
  uses: FaUse[],
  ctx: { taskId?: string; localLines: AssetLine[]; lineId?: string; query: string },
  limit = 8,
): FaSuggestion[] {
  const byKey = new Map<string, FaSuggestion>()
  const get = (url: string) => {
    const key = faKey(url)
    let s = byKey.get(key)
    if (!s) {
      const c = checkAssetUrl(url)
      byKey.set(key, (s = { key, url: c.ok ? c.url : url, label: labelFromUrl(url), here: [], elsewhere: [] }))
    }
    return s
  }
  for (const l of ctx.localLines) if (l.id !== ctx.lineId && faKey(l.faUrl)) get(l.faUrl).here.push(l.name.trim() || 'Untitled asset')
  for (const u of uses) if (u.taskId !== ctx.taskId) get(u.url).elsewhere.push(u)

  const q = ctx.query.trim().toLowerCase()
  const current = faKey(ctx.query)
  return [...byKey.values()]
    .filter((s) => s.key !== current) // already typed in full — nothing to suggest
    .filter(
      (s) =>
        !q ||
        // Decoded too, so "open day" finds …/Open%20Day/…
        readable(s.url).includes(q) ||
        s.label.toLowerCase().includes(q) ||
        s.here.some((n) => n.toLowerCase().includes(q)) ||
        s.elsewhere.some((u) => u.taskName.toLowerCase().includes(q) || u.assetName.toLowerCase().includes(q)),
    )
    .sort((a, b) => Number(b.here.length > 0) - Number(a.here.length > 0) || b.elsewhere.length + b.here.length - (a.elsewhere.length + a.here.length))
    .slice(0, limit)
}

/** "Hero banner, Social tiles (this task) · 2026 Open Day — Teaser +2 more" */
export function describeSharing(s: { here: string[]; elsewhere: FaUse[] }, max = 2): string {
  const parts: string[] = []
  if (s.here.length) parts.push(`${s.here.slice(0, max).join(', ')}${s.here.length > max ? ` +${s.here.length - max}` : ''} (this task)`)
  if (s.elsewhere.length) {
    const first = s.elsewhere.slice(0, max).map((u) => `${u.taskName} — ${u.assetName}`)
    parts.push(`${first.join(' · ')}${s.elsewhere.length > max ? ` +${s.elsewhere.length - max} more` : ''}`)
  }
  return parts.join(' · ')
}
