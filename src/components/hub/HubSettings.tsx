import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ExternalLink, Loader2, Pencil, Play, Plus, Search, Trash2, X } from 'lucide-react'
import { useStore } from '../../data/store'
import { useAuth } from '../../lib/auth'
import { checkAssetUrl, linkHost, parseVideoUrl, verifyVideo, youtubeInfo } from '../../lib/links'
import { Poster } from './Poster'
import { cx, formatDate, toMessage } from '../../lib/format'
import { Modal } from '../ui/Modal'
import { MIcon } from '../ui/MIcon'
import { FaLinkInput } from '../FaLinkInput'
import { VideoCategoryPicker } from '../VideoCategoryChips'
import { VideoViewPrefs } from '../VideoViewPrefs'
import { VideoSpecsPicker, specsText, type Specs } from '../VideoSpecs'
import { RemoveVideoDialog } from './RemoveVideoDialog'
import { ClearButton } from '../ui/ClearButton'
import { MIN_COVER_VIDEOS, coverEligible, isCoverVideo, ownSize, ratioLabel, type HubVideo } from '../../lib/hubVideos'
import { SizeList } from './VideoDetail'
import { DEFAULT_SETTINGS } from '../../constants'
import type { AssetLine, ShowcaseVideo, StandaloneVideo, Task, VideoShape } from '../../types'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * The Videos Hub's own Settings (signed-in only): add videos that aren't on any task,
 * and an overview table of EVERY video the hub shows — from tasks or added here.
 * Videos added here are kept in settings.hubVideos; ones on tasks are managed on the task.
 */
export function HubSettings({
  videos,
  onOpenVideo,
  onOpenTask,
}: {
  videos: HubVideo[]
  onOpenVideo: (v: HubVideo) => void
  /** Opens a task's details — or, with 'assets', straight on its Assets panel (to edit its videos). */
  onOpenTask: (taskId: string, on?: 'details' | 'assets') => void
}) {
  const { settings, saveSettings, tasks, updateTask } = useStore()
  // ── Move a video to another task (or off tasks, into VideoView's own) ──
  const { user: me } = useAuth()
  const moveVideo = async (v: HubVideo, target: string | null) => {
    if ((target === null && v.standaloneId) || (target !== null && target === v.taskId)) return
    const today = new Date().toISOString().slice(0, 10)
    // The video as it's stored now.
    const src = v.taskId ? tasks.find((t) => t.id === v.taskId) : undefined
    const line = src?.links?.lines.find((l) => l.id === v.lineId)
    const own = v.standaloneId ? (settings.hubVideos ?? []).find((h) => h.id === v.standaloneId) : undefined
    const entry: ShowcaseVideo | undefined = line
      ? line.videos.find((x) => x.id === v.entryId)
      : own && {
          id: crypto.randomUUID(),
          url: own.url,
          provider: 'youtube',
          videoId: own.videoId,
          ...(own.title ? { title: own.title } : {}),
          categories: own.categories,
          addedAt: own.addedAt,
          ...(own.description ? { description: own.description } : {}),
          ...(own.sizes?.length ? { sizes: own.sizes } : {}),
          ...(own.lengths?.length ? { lengths: own.lengths } : {}),
          ...(own.shape ? { shape: own.shape } : {}),
          ...(own.ratio ? { ratio: own.ratio } : {}),
        }
    if (!entry) throw new Error('That video wasn’t found — reload and try again.')
    // Alone on its line (no other videos, images or PDFs)? Then the whole line moves (its name and FA link too).
    const alone = !!line && line.videos.length === 1 && !line.imageIds.length && !line.publications?.length
    const faUrl = line?.faUrl ?? own?.faUrl ?? ''
    const taskInput = (t: Task) => {
      const { id: _i, createdAt: _c, updatedAt: _u, createdBy: _b, ...input } = t
      return input
    }
    // 1 · Add it where it's going.
    if (target) {
      const t = tasks.find((x) => x.id === target)
      if (!t) throw new Error('That task wasn’t found — reload and try again.')
      const moved: AssetLine = alone && line ? { ...line, id: crypto.randomUUID() } : { id: crypto.randomUUID(), name: v.title, faUrl, imageIds: [], videos: [entry] }
      await updateTask(t.id, { ...taskInput(t), links: { ...t.links, lines: [...(t.links?.lines ?? []), moved] } })
    } else {
      const sv: StandaloneVideo = {
        id: crypto.randomUUID(),
        url: entry.url || `https://www.youtube.com/watch?v=${entry.videoId}`,
        videoId: entry.videoId,
        title: v.title,
        categories: entry.categories ?? [],
        addedAt: (entry.addedAt ?? v.date ?? today).slice(0, 10),
        faUrl,
        ...(entry.description ? { description: entry.description } : {}),
        ...(entry.sizes?.length ? { sizes: entry.sizes } : {}),
        ...(entry.lengths?.length ? { lengths: entry.lengths } : {}),
        ...(entry.shape ? { shape: entry.shape } : {}),
        ...(entry.ratio ? { ratio: entry.ratio } : {}),
        ...(me ? { addedBy: me } : {}),
      }
      await saveSettings({ ...settings, hubVideos: [sv, ...(settings.hubVideos ?? [])] })
    }
    // 2 · Take it off where it was.
    if (src && line) {
      const lines = alone ? src.links!.lines.filter((l) => l.id !== line.id) : src.links!.lines.map((l) => (l.id === line.id ? { ...l, videos: l.videos.filter((x) => x.id !== entry.id) } : l))
      await updateTask(src.id, { ...taskInput(src), links: { ...src.links, lines } })
    } else if (own) {
      await saveSettings({ ...settings, hubVideos: (settings.hubVideos ?? []).filter((h) => h.id !== own.id) })
    }
  }

  // ── Edit a video's details right in the list ──
  // VideoView's own videos live in settings.hubVideos; a task's videos on its asset lines (the
  // final-artwork link is the LINE's, shared by every video on it). Saved straight away.
  const [saveError, setSaveError] = useState<string | null>(null)
  const titleSource = settings.videoHub?.titleSource ?? 'youtube'
  const catIds = (names: string[]) => (settings.videoCategories ?? []).filter((c) => names.includes(c.name)).map((c) => c.id)
  const saveVideo = async (v: HubVideo, patch: { title?: string; categories?: string[]; sizes?: string[]; lengths?: string[]; faUrl?: string; addedAt?: string }) => {
    setSaveError(null)
    try {
      if (v.standaloneId) {
        const list = settings.hubVideos ?? []
        await saveSettings({
          ...settings,
          hubVideos: list.map((h) =>
            h.id !== v.standaloneId
              ? h
              : {
                  ...h,
                  ...(patch.title !== undefined ? { title: patch.title } : {}),
                  ...(patch.categories ? { categories: patch.categories } : {}),
                  ...(patch.sizes ? { sizes: patch.sizes } : {}),
                  ...(patch.lengths ? { lengths: patch.lengths } : {}),
                  ...(patch.faUrl !== undefined ? { faUrl: patch.faUrl } : {}),
                  ...(patch.addedAt ? { addedAt: patch.addedAt } : {}),
                },
          ),
        })
        return
      }
      const t = tasks.find((x) => x.id === v.taskId)
      if (!t) throw new Error('Its task wasn’t found — reload and try again.')
      const lines = (t.links?.lines ?? []).map((l) => {
        if (l.id !== v.lineId) return l
        // The title is the asset line's name when VideoView shows asset names (a one-video line).
        const titleOnLine = patch.title !== undefined && titleSource === 'asset' && l.videos.length === 1
        return {
          ...l,
          ...(patch.faUrl !== undefined ? { faUrl: patch.faUrl } : {}),
          ...(titleOnLine ? { name: patch.title! } : {}),
          videos: l.videos.map((x) =>
            x.id !== v.entryId
              ? x
              : {
                  ...x,
                  ...(patch.title !== undefined && !titleOnLine ? { title: patch.title } : {}),
                  ...(patch.categories ? { categories: patch.categories } : {}),
                  ...(patch.sizes ? { sizes: patch.sizes } : {}),
                  ...(patch.lengths ? { lengths: patch.lengths } : {}),
                  ...(patch.addedAt ? { addedAt: patch.addedAt } : {}),
                },
          ),
        }
      })
      // Built from the task's CURRENT stored values, so nothing else on it changes.
      const { id, createdAt: _c, updatedAt: _u, createdBy: _b, ...input } = t
      await updateTask(id, { ...input, links: { ...t.links, lines } })
    } catch (e) {
      setSaveError(toMessage(e))
    }
  }
  const [editing, setEditing] = useState<HubVideo | null>(null)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<HubVideo | null>(null)
  const [moving, setMoving] = useState<HubVideo | null>(null)
  const [q, setQ] = useState('')
  // A dev-side column: each video's shape (vertical / landscape, from YouTube). Off by default; remembered.
  const [showShape, setShowShape] = useState(() => {
    try {
      return localStorage.getItem('mwr.hub.showShape') === '1'
    } catch {
      return false
    }
  })
  const toggleShape = () =>
    setShowShape((on) => {
      try {
        localStorage.setItem('mwr.hub.showShape', on ? '0' : '1')
      } catch {
        /* fine */
      }
      return !on
    })
  const [source, setSource] = useState<'all' | 'task' | 'hub'>('all')
  const [tab, setTabState] = useState<'settings' | 'videos'>(() => {
    try {
      return localStorage.getItem('mwr.hub.settingsTab') === 'settings' ? 'settings' : 'videos'
    } catch {
      return 'videos'
    }
  })
  const setTab = (t: 'settings' | 'videos') => {
    setTabState(t)
    try {
      localStorage.setItem('mwr.hub.settingsTab', t)
    } catch {
      /* fine */
    }
  }

  const hubVideos = settings.hubVideos ?? []
  const iconFor = (name: string) => settings.videoCategories?.find((c) => c.name === name)?.icon ?? 'movie'

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return videos.filter(
      (v) =>
        (source === 'all' || (source === 'hub' ? !!v.standaloneId : !v.standaloneId)) &&
        (!s || [v.title, v.taskName, ...v.categories].some((x) => x.toLowerCase().includes(s))),
    )
  }, [videos, q, source])
  const counts = { all: videos.length, task: videos.filter((v) => !v.standaloneId).length, hub: videos.filter((v) => v.standaloneId).length }

  // Which videos may be Home's cover: every landscape one by default (new ones too), at least
  // MIN_COVER_VIDEOS. Vertical / square videos never can (they'd be cropped to fit the wide cover).
  const prefs = settings.videoHub ?? DEFAULT_SETTINGS.videoHub
  const excluded = prefs.coverExcluded
  const onCover = videos.filter((v) => isCoverVideo(v, videos, excluded)).length
  const coverLocked = videos.filter(coverEligible).length <= MIN_COVER_VIDEOS
  const coverState = (v: HubVideo) => {
    if (!coverEligible(v))
      return {
        on: false,
        blocked: true,
        notLandscape: true,
        why: `Only landscape videos can be the cover — a ${v.shape === 'square' ? 'square' : 'vertical'} video would be cropped to fit Home’s wide cover`,
      }
    const on = isCoverVideo(v, videos, excluded)
    const blocked = coverLocked || (on && onCover <= MIN_COVER_VIDEOS)
    const why = coverLocked
      ? `With ${MIN_COVER_VIDEOS} or fewer videos, every video is a cover`
      : on && onCover <= MIN_COVER_VIDEOS
        ? `At least ${MIN_COVER_VIDEOS} videos stay on the cover`
        : on
          ? 'Can be the cover on Home — untick to keep it off'
          : 'Kept off the cover — tick to allow it'
    return { on, blocked, why, notLandscape: false }
  }
  const toggleCover = (v: HubVideo) => {
    const { on, blocked } = coverState(v)
    if (blocked) return
    const keys = new Set(videos.map((x) => x.key))
    // Drop keys of videos that are gone while we're here.
    const next = on ? [...excluded.filter((k) => keys.has(k)), v.key] : excluded.filter((k) => k !== v.key && keys.has(k))
    void saveSettings({ ...settings, videoHub: { ...prefs, coverExcluded: next } })
  }
  const coverBox = (v: HubVideo, small = false) => {
    const { on, blocked, why, notLandscape } = coverState(v)
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        aria-disabled={blocked}
        aria-label={`${v.title} on the cover`}
        title={why}
        onClick={() => toggleCover(v)}
        className={cx(
          'flex shrink-0 items-center justify-center rounded-md border transition',
          small ? 'h-[18px] w-[18px]' : 'h-5 w-5',
          on ? 'border-rmit-red bg-rmit-red text-white' : 'border-line bg-card hover:border-faint',
          // Not landscape: greyed right out (it can never be the cover).
          notLandscape ? 'cursor-not-allowed border-dashed bg-subtle opacity-40' : blocked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        )}
      >
        {on && <Check className={small ? 'h-3 w-3' : 'h-3.5 w-3.5'} strokeWidth={3} />}
      </button>
    )
  }

  return (
    <div className="mx-auto max-w-[96rem] space-y-8 pb-28 pt-2 md:pb-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-[2rem] font-bold leading-tight">VideoView settings</h1>
          <p className="mt-1.5 text-sm text-muted">
            Add videos that aren’t part of any task, and see every video VideoView is showing. Videos on tasks are managed on their task.
          </p>
        </div>
        {/* Adding a video is a pop-up from here (it used to be a card on the page). */}
        <button type="button" className="btn-primary shrink-0" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" /> Add external videos
        </button>
      </header>

      {/* ── Two tabs: All videos (default) | Settings — remembered per browser ── */}
      <div role="tablist" aria-label="VideoView settings" className="inline-flex items-center gap-0.5 rounded-xl bg-card p-1 shadow-soft ring-1 ring-line">
        {(
          [
            ['videos', 'All videos', videos.length],
            ['settings', 'Settings', null],
          ] as const
        ).map(([k, label, n]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cx(
              'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition',
              tab === k ? 'bg-rmit-navy text-white dark:bg-navy-300' : 'text-muted hover:text-ink',
            )}
          >
            {label}
            {n !== null && <span className={cx('text-xs font-medium', tab === k ? 'text-white/70' : 'text-faint')}>{n}</span>}
          </button>
        ))}
      </div>

      {/* ── Settings tab: titles, default theme, categories — the same as the dashboard's Settings → VideoView ── */}
      {tab === 'settings' && (
      <section className="rounded-3xl bg-card p-5 ring-1 ring-line sm:p-7">
        <h2 className="text-base font-bold">Display & categories</h2>
        <p className="mb-5 mt-0.5 text-xs text-muted">Also in the dashboard’s Settings → VideoView — changes show in both.</p>
        <VideoViewPrefs />
      </section>
      )}

      {/* ── All videos tab: every video in VideoView ── */}
      {tab === 'videos' && (
      <section className="rounded-3xl bg-card ring-1 ring-line">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4 sm:px-8">
          {/* (The tab names the list; here, just what the filters leave.) */}
          <p className="mr-auto text-sm text-muted">
            {rows.length === videos.length ? `${videos.length} video${videos.length === 1 ? '' : 's'}` : `Showing ${rows.length} of ${videos.length}`}
            {videos.length > 0 && (
              <span className="text-faint" title={`Home's cover picks from these — at least ${MIN_COVER_VIDEOS}`}>
                {' '}· {onCover} on the cover
              </span>
            )}
          </p>
          <div role="radiogroup" aria-label="Source" className="inline-flex items-center gap-0.5">
            {(
              [
                ['all', 'All'],
                ['task', 'On tasks'],
                ['hub', 'Added here'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={source === k}
                onClick={() => setSource(k)}
                className={cx('rounded-lg px-3 py-1.5 text-[13px] font-semibold transition', source === k ? 'bg-subtle text-ink' : 'text-faint hover:text-ink')}
              >
                {label} <span className="font-medium text-faint">{counts[k]}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={toggleShape}
            aria-pressed={showShape}
            title="Show each video's shape (vertical / landscape, as YouTube reports it)"
            className={cx(
              'hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition md:inline-flex',
              showShape ? 'bg-subtle text-ink' : 'text-faint hover:text-ink',
            )}
          >
            <ShapeIcon shape="vertical" /> Shape
          </button>
          <label className="flex h-9 w-full items-center gap-2 rounded-xl bg-subtle px-3 sm:w-64">
            <Search className="h-4 w-4 shrink-0 text-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search videos" aria-label="Search videos" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint" />
            {q && (
              <button type="button" onClick={() => setQ('')} aria-label="Clear search" className="text-faint hover:text-ink">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </label>
        </div>

        {saveError && <p className="border-b border-line bg-rmit-red/10 px-5 py-2.5 text-sm text-rmit-red sm:px-8">Couldn’t save that change — {saveError}</p>}
        {/* Phones: one card per video (the table needs ~860px). */}
        <ul className="divide-y divide-line md:hidden">
          {rows.map((v) => {
            const own = v.standaloneId ? hubVideos.find((h) => h.id === v.standaloneId) : undefined
            return (
              <li key={v.key} className="flex items-start gap-3 px-5 py-4">
                <button type="button" onClick={() => onOpenVideo(v)} aria-label={`Watch ${v.title}`} className="shrink-0">
                  <span className="relative block h-[54px] w-24 overflow-hidden rounded-lg">
                    <Poster videoId={v.videoId} ratio={v.ratio} />
                  </span>
                </button>
                <div className="min-w-0 flex-1">
                  <button type="button" onClick={() => onOpenVideo(v)} className="line-clamp-2 text-left text-sm font-semibold">
                    {v.title}
                  </button>
                  <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                    <span>{formatDate(v.date)}</span>
                    <span className="text-faint">·</span>
                    {v.taskId ? (
                      <button type="button" onClick={() => onOpenTask(v.taskId!)} className="max-w-full truncate underline decoration-line underline-offset-2">
                        {v.taskName}
                      </button>
                    ) : (
                      <span>Added here{own?.addedBy ? ` · ${own.addedBy}` : ''}</span>
                    )}
                  </p>
                  {(ownSize(v) || specsText(v)) && (
                    <p className="mt-1 text-[11px] text-muted">
                      <SizeList own={ownSize(v)} others={v.sizes} />
                      {v.lengths.length > 0 && <> · {v.lengths.join(', ')}</>}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <span className="mr-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
                      {coverBox(v, true)} Cover
                    </span>
                    {v.categories.map((c) => (
                      <span key={c} className="inline-flex items-center gap-1 rounded-full bg-subtle py-0.5 pl-1.5 pr-2 text-[11px] font-medium text-muted">
                        <MIcon name={iconFor(c)} size={13} />
                        {c}
                      </span>
                    ))}
                    {v.faUrl && (
                      <a href={v.faUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full bg-subtle px-2 py-0.5 text-[11px] font-medium text-muted">
                        FA · {linkHost(v.faUrl)}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <RowActions v={v} own={own} onEdit={() => setEditing(v)} onRemove={() => setRemoving(v)} />
                </div>
              </li>
            )
          })}
          {rows.length === 0 && (
            <li className="px-5 py-10 text-center text-sm text-muted">
              {videos.length ? 'Nothing matches.' : 'No videos yet — use Add external videos, or put a YouTube link on a task’s asset line.'}
            </li>
          )}
        </ul>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[1220px] text-left text-sm">
            <thead>
              <tr className="whitespace-nowrap text-[11px] font-bold uppercase tracking-[0.12em] text-faint">
                <th className="py-3.5 pl-6 pr-4 font-bold sm:pl-8">Video</th>
                <th className="px-4 py-3.5 font-bold">Categories</th>
                <th className="px-4 py-3.5 font-bold" title="Other sizes and lengths in the FA folder (not uploaded)">Specs</th>
                <th className="w-20 px-4 py-3.5 font-bold" title={`Which videos Home's cover can show — landscape only, at least ${MIN_COVER_VIDEOS}`}>
                  Cover
                </th>
                <th className="px-4 py-3.5 font-bold">Source</th>
                <th className="px-4 py-3.5 font-bold">Final artwork</th>
                <th className="px-4 py-3.5 font-bold">Uploaded</th>
                <th className={cx('w-24 py-3.5 pl-4', showShape ? 'pr-2' : 'pr-6 sm:pr-8')} aria-label="Actions" />
                {showShape && (
                  <th className="w-24 py-3.5 pl-2 pr-6 font-bold sm:pr-8" title="As YouTube reports it">
                    Shape
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-line border-t border-line">
              {rows.map((v) => {
                const own = v.standaloneId ? hubVideos.find((h) => h.id === v.standaloneId) : undefined
                return (
                  <tr key={v.key} className="align-middle transition hover:bg-subtle/60">
                    <td className="py-4 pl-6 pr-4 sm:pl-8">
                      <div className="flex min-w-0 items-center gap-3">
                        <button type="button" onClick={() => onOpenVideo(v)} title={`Watch ${v.title}`} className="relative h-12 w-[86px] shrink-0 overflow-hidden rounded-lg">
                          <Poster videoId={v.videoId} ratio={v.ratio} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditing(v)}
                          title={own ? 'Edit this video' : 'Edit on its task (opens the task’s assets)'}
                          className="line-clamp-2 max-w-[30rem] text-left font-semibold transition hover:text-rmit-red"
                        >
                          {v.title}
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="max-w-[18rem]">
                        <VideoCategoryPicker
                          value={catIds(v.categories)}
                          onChange={(ids) => ids.length > 0 && void saveVideo(v, { categories: ids })}
                          label={`Categories of ${v.title}`}
                        />
                      </div>
                    </td>
                    {/* Specs: the other sizes / lengths in the FA folder. */}
                    <td className="px-4 py-4 text-xs text-muted">
                      {/* One quiet line: ▶ this video's own size, then the other versions in the FA folder — click to edit those. */}
                      <div className="max-w-[15rem]">
                        <VideoSpecsPicker
                          bare
                          prefix={
                            ownSize(v) && (
                              <span className="inline-flex items-center gap-1 font-medium text-ink" title="This video’s own size">
                                <Play className="h-2 w-2 fill-current" aria-label="This video" />
                                {ownSize(v)}
                              </span>
                            )
                          }
                          // The picker lists the OTHER versions only (its own size is shown before it).
                          value={{ sizes: v.sizes.filter((x) => x !== ownSize(v)), lengths: v.lengths }}
                          onChange={(sp) => void saveVideo(v, { sizes: sp.sizes, lengths: sp.lengths })}
                          label={`Other versions of ${v.title}`}
                          emptyText="—"
                        />
                      </div>
                    </td>
                    {/* Cover: after the specs (at the far left it read like "select rows"). */}
                    <td className="px-4 py-4">{coverBox(v)}</td>
                    <td className="px-4 py-4">
                      <span className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setMoving(v)}
                          title="Click to move this video to another task"
                          aria-label={`Move: ${v.title}`}
                          className={cx(
                            '-mx-1 line-clamp-2 max-w-[20rem] rounded-md px-1 text-left decoration-dashed decoration-faint underline-offset-4 transition hover:bg-subtle hover:underline',
                            !v.taskId && 'text-muted',
                          )}
                        >
                          {v.taskId ? v.taskName : `Added here${own?.addedBy ? ` · ${own.addedBy}` : ''}`}
                        </button>
                        {v.taskId && (
                          <button type="button" onClick={() => onOpenTask(v.taskId!)} title="View the task’s details" aria-label="View the task’s details" className="text-faint transition hover:text-ink">
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <span className="inline-flex items-center gap-1.5">
                        <InlineText
                          value={v.faUrl}
                          display={v.faUrl ? linkHost(v.faUrl) : ''}
                          placeholder="Add a link"
                          label={`Final artwork link of ${v.title}`}
                          hint={v.taskId ? 'The asset line’s link — shared by every video on that line' : undefined}
                          className="text-muted"
                          inputClassName="w-64"
                          validate={(t) => {
                            if (!t.trim()) return null
                            const c = checkAssetUrl(t)
                            return c.ok ? null : c.reason
                          }}
                          onSave={(t) => {
                            const c = t.trim() ? checkAssetUrl(t) : null
                            return saveVideo(v, { faUrl: c?.ok ? c.url : '' })
                          }}
                        />
                        {v.faUrl && (
                          <a href={v.faUrl} target="_blank" rel="noopener noreferrer" title={`Open ${v.faUrl}`} aria-label="Open the final artwork link" className="text-faint transition hover:text-ink">
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-muted">
                      <InlineDate value={v.date ?? ''} label={`Upload date of ${v.title}`} onSave={(d) => saveVideo(v, { addedAt: d })} />
                    </td>
                    <td className={cx('py-4 pl-4 text-right', showShape ? 'pr-2' : 'pr-6 sm:pr-8')}>
                      {/* Edit (a task video opens its task's Assets) and remove (a task video asks: link or whole line). */}
                      <span className="inline-flex items-center gap-0.5">
                        <RowActions v={v} own={own} onEdit={() => setEditing(v)} onRemove={() => setRemoving(v)} />
                      </span>
                    </td>
                    {showShape && (
                      <td className="whitespace-nowrap py-4 pl-2 pr-6 text-[11px] text-faint sm:pr-8">
                        {v.shape ? (
                          <span className="inline-flex items-center gap-1.5" title={v.ratio ? `${v.ratio} : 1` : undefined}>
                            <ShapeIcon shape={v.shape} />
                            {v.shape === 'vertical' ? 'Vertical' : v.shape === 'square' ? 'Square' : 'Landscape'}
                            {v.ratio && <span className="tabular-nums text-muted">{ratioLabel(v.ratio)}</span>}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={showShape ? 9 : 8} className="px-7 py-12 text-center text-sm text-muted">
                    {videos.length ? 'Nothing matches.' : 'No videos yet — use Add external videos, or put a YouTube link on a task’s asset line.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title="Add external videos" widthClass="max-w-2xl" closeOnBackdrop={false}>
        <p className="-mt-1 mb-5 text-sm text-muted">A YouTube link (public or unlisted). It shows in VideoView straight away.</p>
        {adding && <VideoForm key="add" all={videos} onDone={() => setAdding(false)} />}
      </Modal>

      <EditVideoModal video={editing} all={videos} onClose={() => setEditing(null)} onOpenTask={onOpenTask} />

      <RemoveVideoDialog video={removing} onClose={() => setRemoving(null)} />

      <Modal open={!!moving} onClose={() => setMoving(null)} title="Move video" widthClass="max-w-xl">
        {moving && <MovePanel video={moving} onMove={(target) => moveVideo(moving, target)} onDone={() => setMoving(null)} />}
      </Modal>
    </div>
  )
}

/** A tiny outline rectangle: tall for vertical, square, wide for landscape. */
function ShapeIcon({ shape }: { shape: VideoShape }) {
  return (
    <span
      aria-hidden
      className={cx('inline-block shrink-0 rounded-[2px] border-[1.5px] border-current', shape === 'vertical' ? 'h-3 w-[7px]' : shape === 'square' ? 'h-[9px] w-[9px]' : 'h-[7px] w-3')}
    />
  )
}


/** Add (no `initial`) or edit a hub video: YouTube link (checked), title, categories, FA link, date, description. */
export function VideoForm({
  all,
  initial,
  onDone,
  selfKey,
  onSubmit,
  submitLabel,
}: {
  all: HubVideo[]
  initial?: StandaloneVideo
  onDone?: () => void
  /** The video being edited (its catalogue key) — not a duplicate of itself. */
  selfKey?: string
  /** Save somewhere else (a task video saves onto its task) instead of VideoView's own list. */
  onSubmit?: (video: StandaloneVideo) => Promise<void>
  /** The save button's words (default "Save changes" / "Add to VideoView"). */
  submitLabel?: string
}) {
  const { settings, saveSettings } = useStore()
  const { user } = useAuth()
  const [url, setUrl] = useState(initial?.url ?? '')
  const urlRef = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState(initial?.title ?? '')
  const [titleTouched, setTitleTouched] = useState(!!initial)
  const [cats, setCats] = useState<string[]>(initial?.categories ?? [])
  const [specs, setSpecs] = useState<Specs>({ sizes: initial?.sizes ?? [], lengths: initial?.lengths ?? [] })
  const [fa, setFa] = useState(initial?.faUrl ?? '')
  const [date, setDate] = useState(initial?.addedAt ?? today())
  const [description, setDescription] = useState(initial?.description ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tried, setTried] = useState(false)

  const parsed = url.trim() ? parseVideoUrl(url) : null
  const ytId = parsed?.ok && parsed.provider === 'youtube' ? parsed.videoId : null
  const linkProblem = !parsed ? null : !parsed.ok ? parsed.reason : parsed.provider !== 'youtube' ? 'The hub plays YouTube videos only.' : null
  // Already in the hub? (On a task, or added here — editing skips itself.)
  const dupe = ytId ? all.find((v) => v.videoId === ytId && v.key !== selfKey && v.standaloneId !== initial?.id) : undefined
  // YouTube's own description — the guide in the Description box (shown when it's left empty).
  const [ytDesc, setYtDesc] = useState<string | null>(null)
  useEffect(() => {
    setYtDesc(null)
    if (!ytId) return
    let live = true
    void youtubeInfo(ytId).then((i) => live && setYtDesc(i?.description ?? ''))
    return () => {
      live = false
    }
  }, [ytId])

  // Check the video with YouTube a moment after the link looks right; take its title.
  const [check, setCheck] = useState<{ id: string; state: 'checking' | 'ok' | 'bad'; reason?: string; shape?: VideoShape; ratio?: number } | null>(
    initial ? { id: initial.videoId, state: 'ok', shape: initial.shape, ratio: initial.ratio } : null,
  )
  useEffect(() => {
    if (!ytId || (initial && ytId === initial.videoId)) return
    let live = true
    setCheck({ id: ytId, state: 'checking' })
    const t = window.setTimeout(async () => {
      const res = await verifyVideo({ provider: 'youtube', videoId: ytId, url })
      if (!live) return
      if (!res.ok) return setCheck({ id: ytId, state: 'bad', reason: res.reason })
      setCheck({ id: ytId, state: 'ok', shape: res.shape, ratio: res.ratio })
      if (!titleTouched && res.title) setTitle(res.title)
    }, 450)
    return () => {
      live = false
      window.clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ytId])
  const checked = !!ytId && check?.id === ytId ? check : null

  const faCheck = fa.trim() ? checkAssetUrl(fa) : null
  const problems = [
    !url.trim() && 'Paste a YouTube link.',
    linkProblem,
    dupe && (dupe.taskId ? `Already in VideoView — on the task “${dupe.taskName}”.` : 'Already in VideoView.'),
    checked?.state === 'bad' && checked.reason,
    !title.trim() && 'Give it a title.',
    !initial && cats.length === 0 && 'Pick at least one category.',
    faCheck && !faCheck.ok && `FA link — ${faCheck.reason}`,
  ].filter(Boolean) as string[]
  const ready = problems.length === 0 && checked?.state === 'ok'

  const save = async () => {
    setTried(true)
    if (!ready || !ytId) return
    setSaving(true)
    setError(null)
    const list = settings.hubVideos ?? []
    const video: StandaloneVideo = {
      id: initial?.id ?? crypto.randomUUID(),
      url: `https://www.youtube.com/watch?v=${ytId}`,
      videoId: ytId,
      title: title.trim(),
      categories: cats,
      addedAt: date || today(),
      faUrl: faCheck?.ok ? faCheck.url : '',
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(specs.sizes.length ? { sizes: specs.sizes } : {}),
      ...(specs.lengths.length ? { lengths: specs.lengths } : {}),
      ...(check?.id === ytId && check.shape ? { shape: check.shape } : {}),
      ...(check?.id === ytId && check.ratio ? { ratio: check.ratio } : {}),
      ...(initial?.addedBy ? { addedBy: initial.addedBy } : user ? { addedBy: user } : {}),
    }
    try {
      if (onSubmit) await onSubmit(video)
      else await saveSettings({ ...settings, hubVideos: initial ? list.map((v) => (v.id === initial.id ? video : v)) : [video, ...list] })
      if (initial || onDone) onDone?.()
      else {
        setUrl('')
        setTitle('')
        setTitleTouched(false)
        setCats([])
        setFa('')
        setDate(today())
        setDescription('')
        setTried(false)
        setCheck(null)
      }
    } catch (e) {
      setError(toMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const label = 'mb-1.5 block text-xs font-semibold text-ink'
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        // Opened from inside another form (a task's Assets): React bubbles submit through the portal —
        // don't let it submit (and close) the task too.
        e.stopPropagation()
        void save()
      }}
      className="grid gap-x-5 gap-y-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
    >
      <div className="md:col-span-2">
        <span className={label}>
          YouTube link <span className="text-rmit-red">*</span>
        </span>
        <div className="flex items-center gap-3">
          {ytId && (
            <span className="relative h-12 w-[86px] shrink-0 overflow-hidden rounded-lg">
              <Poster videoId={ytId} ratio={checked?.ratio} loading="eager" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <span className="relative block">
              <input
                ref={urlRef}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://youtu.be/…"
                aria-label="YouTube link"
                autoFocus={!initial}
                className={cx('input', url && 'pr-9', (linkProblem || dupe || checked?.state === 'bad') && 'border-rmit-red')}
              />
              {url && (
                <ClearButton
                  label="Clear YouTube link"
                  onClear={() => {
                    setUrl('')
                    urlRef.current?.focus()
                  }}
                />
              )}
            </span>
            {ytId && checked?.state === 'checking' && (
              <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-muted">
                <Loader2 className="h-3 w-3 animate-spin" /> Checking with YouTube…
              </p>
            )}
            {(linkProblem || dupe || checked?.state === 'bad') && (
              <p className="mt-1 text-[11px] font-medium text-rmit-red">{linkProblem ?? (dupe ? problems.find((p) => p.startsWith('Already')) : checked?.reason)}</p>
            )}
          </div>
        </div>
      </div>

      <label className="block md:col-span-2">
        <span className={label}>
          Title <span className="text-rmit-red">*</span> <span className="font-normal text-faint">YouTube’s, when the link is checked — change it if you like</span>
        </span>
        <input
          value={title}
          onChange={(e) => {
            setTitle(e.target.value)
            setTitleTouched(true)
          }}
          aria-label="Title"
          className={cx('input', tried && !title.trim() && 'border-rmit-red')}
        />
      </label>

      <div>
        <span className={label}>
          Category {!initial && <span className="text-rmit-red">*</span>}
        </span>
        <VideoCategoryPicker value={cats} onChange={setCats} invalid={tried} label="Video categories" />
      </div>

      <div>
        <span className={label}>
          Other versions <span className="font-normal text-faint">optional — sizes / lengths in the FA folder</span>
        </span>
        <VideoSpecsPicker value={specs} onChange={setSpecs} />
      </div>

      <label className="block">
        <span className={label}>Upload date</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Upload date" className="input" />
      </label>

      <div className="md:col-span-2">
        <span className={label}>
          FA link <span className="font-normal text-faint">optional — where the final files live</span>
        </span>
        <FaLinkInput value={fa} onChange={setFa} localLines={[]} prefix={false} placeholder="https://…sharepoint.com/…" />
      </div>

      <label className="block md:col-span-2">
        <span className={label}>
          Description{' '}
          <span className="font-normal text-faint">{description.trim() ? 'own — replaces YouTube’s' : 'YouTube’s is shown (greyed) — type to write your own'}</span>
        </span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={5}
          aria-label="Description"
          placeholder={!ytId ? 'Shown in VideoView' : ytDesc === null ? 'Loading YouTube’s description…' : ytDesc || 'No YouTube description — write one here'}
          className="input resize-y text-[13px] leading-relaxed"
        />
        <span className="mt-1.5 flex gap-3 text-[11px]">
          {!description.trim() && !!ytDesc && (
            <button type="button" onClick={() => setDescription(ytDesc)} className="font-semibold text-muted underline-offset-2 hover:text-ink hover:underline">
              Edit YouTube’s
            </button>
          )}
          {!!description.trim() && (
            <button type="button" onClick={() => setDescription('')} className="font-semibold text-muted underline-offset-2 hover:text-ink hover:underline">
              Use YouTube’s instead
            </button>
          )}
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : initial ? null : <Plus className="h-4 w-4" />}
          {submitLabel ?? (initial ? 'Save changes' : 'Add to VideoView')}
        </button>
        {onDone && (
          <button type="button" className="btn-outline" onClick={onDone}>
            Cancel
          </button>
        )}
        {tried && problems.length > 0 && <p className="text-xs font-medium text-rmit-red">{problems[0]}</p>}
        {error && <p className="text-xs font-medium text-rmit-red">{error}</p>}
      </div>
    </form>
  )
}

/**
 * "Edit video" for ANY video: one added in VideoView edits its own entry; one on a task edits that
 * video on its task (title, types, versions, description, FA link, date — even its link) without
 * opening the whole task. The task is a click away for anything else.
 */
export function EditVideoModal({
  video,
  all,
  onClose,
  onOpenTask,
}: {
  video: HubVideo | null
  all: HubVideo[]
  onClose: () => void
  onOpenTask?: (taskId: string, on?: 'details' | 'assets') => void
}) {
  const { settings, tasks, updateTask } = useStore()
  const titleSource = settings.videoHub?.titleSource ?? 'youtube'
  const own = video?.standaloneId ? (settings.hubVideos ?? []).find((h) => h.id === video.standaloneId) : undefined
  const task = video?.taskId ? tasks.find((t) => t.id === video.taskId) : undefined
  const line = task?.links?.lines.find((l) => l.id === video?.lineId)
  const entry = line?.videos.find((x) => x.id === video?.entryId)
  // The task video as the form's starting point — its OWN description only (never YouTube's fallback).
  const initial: StandaloneVideo | undefined =
    own ??
    (video && line && entry
      ? {
          id: entry.id,
          url: entry.url,
          videoId: entry.videoId,
          title: video.title,
          categories: entry.categories ?? [],
          addedAt: entry.addedAt ?? video.date?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
          faUrl: line.faUrl ?? '',
          ...(entry.description ? { description: entry.description } : {}),
          ...(entry.sizes?.length ? { sizes: entry.sizes } : {}),
          ...(entry.lengths?.length ? { lengths: entry.lengths } : {}),
          ...(entry.shape ? { shape: entry.shape } : {}),
          ...(entry.ratio ? { ratio: entry.ratio } : {}),
        }
      : undefined)

  const saveOnTask = async (sv: StandaloneVideo) => {
    const t = tasks.find((x) => x.id === video?.taskId)
    if (!t || !video) throw new Error('Its task wasn’t found — reload and try again.')
    const lines = (t.links?.lines ?? []).map((l) => {
      if (l.id !== video.lineId) return l
      // VideoView shows asset names → a one-video line's name IS the video's title.
      const titleOnLine = titleSource === 'asset' && l.videos.length === 1
      return {
        ...l,
        faUrl: sv.faUrl,
        ...(titleOnLine ? { name: sv.title } : {}),
        videos: l.videos.map((x) => {
          if (x.id !== video.entryId) return x
          const { description: _d, sizes: _s, lengths: _l, ...rest } = x
          return {
            ...rest,
            url: sv.url,
            provider: 'youtube' as const,
            videoId: sv.videoId,
            ...(titleOnLine ? {} : { title: sv.title }),
            categories: sv.categories,
            addedAt: sv.addedAt,
            ...(sv.description ? { description: sv.description } : {}),
            ...(sv.sizes?.length ? { sizes: sv.sizes } : {}),
            ...(sv.lengths?.length ? { lengths: sv.lengths } : {}),
            ...(sv.shape ? { shape: sv.shape } : {}),
            ...(sv.ratio ? { ratio: sv.ratio } : {}),
          }
        }),
      }
    })
    // Built from the task's CURRENT stored values, so nothing else on it changes.
    const { id, createdAt: _c, updatedAt: _u, createdBy: _b, ...input } = t
    await updateTask(id, { ...input, links: { ...t.links, lines } })
  }

  return (
    <Modal open={!!video && !!initial} onClose={onClose} title="Edit video" widthClass="max-w-2xl">
      {video && initial && (
        <>
          {task && (
            <p className="-mt-1 mb-5 flex flex-wrap items-center gap-x-1.5 text-sm text-muted">
              On the task <span className="font-semibold text-ink">{task.name}</span>
              {onOpenTask && (
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    onOpenTask(task.id, 'assets')
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  · Open task <ExternalLink className="h-3 w-3" />
                </button>
              )}
            </p>
          )}
          <VideoForm key={video.key} all={all} initial={initial} selfKey={video.key} onSubmit={own ? undefined : saveOnTask} onDone={onClose} />
        </>
      )}
    </Modal>
  )
}

/** A row's edit / remove icons (every video — a task video's edit opens its task's Assets). */
function RowActions({ v, own, onEdit, onRemove }: { v: HubVideo; own?: StandaloneVideo; onEdit: () => void; onRemove: () => void }) {
  return (
    <>
      <button
        type="button"
        onClick={onEdit}
        title="Edit video"
        aria-label={`Edit ${v.title}`}
        className="rounded-md p-1.5 text-muted transition hover:bg-subtle hover:text-ink"
      >
        <Pencil className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onRemove}
        title={own ? 'Remove from VideoView' : 'Remove… (the video link, or its whole asset line)'}
        aria-label={`Remove ${v.title}`}
        className="rounded-md p-1.5 text-muted transition hover:bg-subtle hover:text-rmit-red"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </>
  )
}

/**
 * Text you click to edit in place: Enter or clicking away saves (if it changed and is valid),
 * Esc cancels. `display` is what's shown when not editing (defaults to the value).
 */
function InlineText({
  value,
  display,
  placeholder = '—',
  label,
  hint,
  className,
  inputClassName,
  validate,
  onSave,
}: {
  value: string
  display?: string
  placeholder?: string
  label: string
  hint?: string
  className?: string
  inputClassName?: string
  validate?: (v: string) => string | null
  onSave: (v: string) => Promise<void> | void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [busy, setBusy] = useState(false)
  const problem = editing && validate ? validate(draft) : null
  const commit = async () => {
    if (problem) return
    if (draft.trim() === value.trim()) return setEditing(false)
    setBusy(true)
    try {
      await onSave(draft)
      setEditing(false)
    } finally {
      setBusy(false)
    }
  }
  if (editing)
    return (
      <span className="inline-flex min-w-0 flex-col">
        <input
          autoFocus
          value={draft}
          disabled={busy}
          aria-label={label}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void commit()
            if (e.key === 'Escape') {
              setDraft(value)
              setEditing(false)
            }
          }}
          className={cx('input h-9 min-w-[12rem] py-1 text-sm', problem && 'border-rmit-red', inputClassName)}
        />
        {problem && <span className="mt-1 text-[11px] text-rmit-red">{problem}</span>}
        {!problem && hint && <span className="mt-1 text-[11px] text-faint">{hint}</span>}
      </span>
    )
  const shown = display ?? value
  return (
    <button
      type="button"
      onClick={() => {
        setDraft(value)
        setEditing(true)
      }}
      title={`Click to edit${hint ? ` — ${hint}` : ''}`}
      aria-label={`Edit: ${label}`}
      className={cx(
        'line-clamp-2 rounded-md px-1 -mx-1 text-left decoration-dashed decoration-faint underline-offset-4 transition hover:bg-subtle hover:underline',
        !shown && 'text-faint',
        className,
      )}
    >
      {shown || placeholder}
    </button>
  )
}

/** A date you click to change (saved as soon as it's picked). */
function InlineDate({ value, label, onSave }: { value: string; label: string; onSave: (d: string) => Promise<void> | void }) {
  const [editing, setEditing] = useState(false)
  if (editing)
    return (
      <input
        type="date"
        autoFocus
        defaultValue={value.slice(0, 10)}
        aria-label={label}
        onBlur={() => setEditing(false)}
        onChange={(e) => {
          if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value) && e.target.value !== value.slice(0, 10)) {
            void onSave(e.target.value)
            setEditing(false)
          }
        }}
        onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
        className="input h-9 py-1 text-sm"
      />
    )
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      title="Click to change the upload date"
      aria-label={`Edit: ${label}`}
      className="-mx-1 rounded-md px-1 decoration-dashed decoration-faint underline-offset-4 transition hover:bg-subtle hover:underline"
    >
      {value ? formatDate(value) : '—'}
    </button>
  )
}

/**
 * Move a video: pick the task it should be on (searchable), or "Not on a task" (VideoView's own).
 * It keeps its categories, specs, date and shape.
 */
function MovePanel({ video, onMove, onDone }: { video: HubVideo; onMove: (target: string | null) => Promise<void>; onDone: () => void }) {
  const { tasks } = useStore()
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const list = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return tasks
      .filter((t) => !t.draft)
      .filter((t) => {
        const hay = `${t.code ?? ''} ${t.name} ${t.campaign} ${t.squad}`.toLowerCase()
        return words.every((w) => hay.includes(w))
      })
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
      .slice(0, 60)
  }, [tasks, q])
  const go = async (target: string | null) => {
    setBusy(target ?? 'none')
    setError(null)
    try {
      await onMove(target)
      onDone()
    } catch (e) {
      setError(toMessage(e))
      setBusy(null)
    }
  }
  const row = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-subtle disabled:cursor-default disabled:hover:bg-transparent'
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        Where should <span className="font-semibold text-ink">{video.title}</span> live? It keeps its categories, specs and date.
      </p>
      <label className="flex h-10 items-center gap-2 rounded-xl bg-subtle px-3">
        <Search className="h-4 w-4 shrink-0 text-faint" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks by code, name, campaign…" aria-label="Search tasks" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint" />
      </label>
      {error && <p className="text-sm text-rmit-red">Couldn’t move it — {error}</p>}
      <div className="max-h-[50vh] overflow-y-auto pr-1">
        <button type="button" disabled={!video.taskId || !!busy} onClick={() => void go(null)} className={row}>
          <span className="flex-1">
            <span className="block font-semibold">Not on a task</span>
            <span className="block text-xs text-muted">VideoView’s own video</span>
          </span>
          {!video.taskId ? <span className="text-xs font-semibold text-faint">Current</span> : busy === 'none' && <Loader2 className="h-4 w-4 animate-spin text-muted" />}
        </button>
        <div className="my-1.5 border-t border-line" />
        {list.map((t) => (
          <button key={t.id} type="button" disabled={t.id === video.taskId || !!busy} onClick={() => void go(t.id)} className={row}>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">
                {t.code && <span className="mr-1.5 font-normal text-faint">[{t.code}]</span>}
                {t.name}
              </span>
              <span className="block truncate text-xs text-muted">{[t.campaign, t.squad].filter(Boolean).join(' · ')}</span>
            </span>
            {t.id === video.taskId ? <span className="text-xs font-semibold text-faint">Current</span> : busy === t.id && <Loader2 className="h-4 w-4 animate-spin text-muted" />}
          </button>
        ))}
        {list.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">No tasks match.</p>}
      </div>
    </div>
  )
}
