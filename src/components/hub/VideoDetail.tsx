import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, ExternalLink, FolderOpen, Link2, Pencil, Trash2, X } from 'lucide-react'
import { isModalOpen } from '../ui/Modal'
import { HubTaskModal } from './HubTaskModal'
import { useStore } from '../../data/store'
import { MIcon } from '../ui/MIcon'
import { HubLockup, previewBrandVariant } from './HubBrand'
import { ytPoster } from '../../lib/youtube'
import { sameFolder, type HubVideo } from '../../lib/hubVideos'
import { labelFromUrl, linkHost } from '../../lib/links'
import { cx, formatDate } from '../../lib/format'

/**
 * One video, as large as the screen allows, with its details beside it — opened from
 * the Videos Hub. Here the viewer is WATCHING, so it's YouTube's normal player with
 * its own controls (the cover and hover previews are the ones kept chrome-free).
 */
export function VideoDetail({
  video,
  all,
  onSwitch,
  onClose,
  actions,
}: {
  video: HubVideo
  all: HubVideo[]
  onSwitch: (v: HubVideo) => void
  onClose: () => void
  /** Signed in: edit / remove this video (same as the cards' corner buttons). */
  actions?: { edit: (v: HubVideo) => void; remove: (v: HubVideo) => void } | null
}) {
  // Esc closes (the player keeps its own keys while it has focus).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A pop-up over it (the task's details) takes Esc first.
      if (e.key === 'Escape' && !document.fullscreenElement && !isModalOpen() && !e.defaultPrevented) {
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  // The task this video belongs to — its details open in a pop-up over the video.
  const { tasks, settings } = useStore()
  const [brand] = useState(previewBrandVariant)
  const iconFor = (name: string) => settings.videoCategories?.find((c) => c.name === name)?.icon ?? 'movie'
  const task = video.taskId ? tasks.find((t) => t.id === video.taskId) : undefined
  const [taskOpen, setTaskOpen] = useState(false)
  useEffect(() => setTaskOpen(false), [video.key])

  const faUrl = video.faUrl
  const folderMates = sameFolder(all, video)
  const src = `https://www.youtube-nocookie.com/embed/${video.videoId}?autoplay=1&rel=0&modestbranding=1&playsinline=1`

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-3 backdrop-blur-md sm:p-5" onClick={onClose}>
      <div
        role="dialog"
        aria-label={video.title}
        onClick={(e) => e.stopPropagation()}
        // Sized by the screen's height: the player gets the full height, the details 400px.
        className="relative flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-black text-ink shadow-2xl lg:w-[min(100%,calc((100vh-2.5rem)*16/9+420px))] lg:flex-row"
      >
        {/* ── The video ── */}
        <div className="flex min-w-0 flex-none items-center bg-black lg:flex-1">
          <div className="relative aspect-video w-full bg-black">
            <iframe
              key={video.key}
              src={src}
              title={video.title}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              className="absolute inset-0 h-full w-full border-0"
            />
          </div>
        </div>

        {/* ── Details: a few calm sections ── */}
        {/* `contain: size` (desktop): the panel never sets the dialog's height — the video does;
            a long "Also in this folder" / "More like this" list scrolls inside instead. */}
        {/* The dialog itself is black (no border): the video's rounded edges meet black, never a light fringe. */}
        <aside
          className={cx(
            'flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto bg-card px-6 lg:w-[420px] lg:flex-none lg:px-10 lg:[contain:size]',
            // With the pinned edit/remove bar, the bar is the panel's bottom edge (no padding under it).
            actions ? 'pb-0' : 'pb-6 lg:pb-8',
          )}
        >
          {/* Header: the hub's lockup + close. Sticky, so on a phone (panel under the video,
              scrolling) the close button never scrolls away — and it's never over the player. */}
          <div className="sticky top-0 z-10 -mx-6 flex items-center gap-3 bg-card px-6 pb-1 pt-5 lg:-mx-10 lg:px-10 lg:pt-8">
            <HubLockup variant={brand} className="min-w-0 h-9" />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-subtle text-muted transition hover:text-ink"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* 1 · What it is: category, title, description. */}
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              {video.categories.map((c) => (
                <span key={c} className="inline-flex items-center gap-1 rounded-full bg-subtle py-1 pl-2 pr-2.5 text-xs font-semibold text-muted">
                  <MIcon name={iconFor(c)} size={15} />
                  {c}
                </span>
              ))}
              {video.demo && <span className="rounded-full bg-subtle px-2.5 py-1 text-xs font-semibold text-faint">Demo</span>}
            </div>
            <h2 className="mt-4 font-display text-[1.75rem] font-bold leading-[1.15]">{video.title}</h2>
            {video.description && <p className="mt-3 text-[13px] leading-relaxed text-muted">{video.description}</p>}
          </div>

          {/* 2 · The facts, as label → value rows. */}
          <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 border-y border-line py-5 text-sm">
            <Fact label="Uploaded">{formatDate(video.date)}</Fact>
            {video.campaign && <Fact label="Campaign">{video.campaign}</Fact>}
            {video.squad && <Fact label="Squad">{video.squad}</Fact>}
            {video.people.length > 0 && <Fact label="Made by">{video.people.join(', ')}</Fact>}
            {/* Other versions in the FA folder (not uploaded here). */}
            {video.sizes.length > 0 && <Fact label="Other sizes">{video.sizes.join(' · ')}</Fact>}
            {video.lengths.length > 0 && <Fact label="Other lengths">{video.lengths.join(' · ')}</Fact>}
            <Fact label="YouTube">
              <a
                href={`https://www.youtube.com/watch?v=${video.videoId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 underline decoration-line underline-offset-4 transition hover:decoration-ink"
              >
                Watch on YouTube
                <ExternalLink className="h-3.5 w-3.5 text-faint" />
              </a>
            </Fact>
            {/* The task it belongs to — a plain link; its details open over the video. */}
            {task && (
              <Fact label="Task">
                <button
                  type="button"
                  onClick={() => setTaskOpen(true)}
                  title="View the task's details"
                  className="text-left underline decoration-line underline-offset-4 transition hover:decoration-ink"
                >
                  {task.name}
                </button>
              </Fact>
            )}
          </dl>

          {/* What stakeholders came for: where the final files are — a soft card, not a solid block. */}
          <section>
            <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-faint">Final artwork</h3>
            {faUrl ? (
              <>
                {/* The card opens the folder; the copy button beside its arrow copies the link. */}
                <div className="mt-3 flex items-center rounded-xl bg-subtle ring-1 ring-line transition focus-within:ring-ink/30 hover:ring-ink/30">
                  <a
                    href={faUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={faUrl}
                    className="group flex min-w-0 flex-1 items-center gap-3 py-3.5 pl-4 pr-2 outline-none"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-card text-ink">
                      <FolderOpen className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{labelFromUrl(faUrl)}</span>
                      <span className="block text-xs text-muted">Open in {linkHost(faUrl)}</span>
                    </span>
                    <ExternalLink className="h-4 w-4 shrink-0 text-muted transition group-hover:text-ink" />
                  </a>
                  <CopyLinkButton url={faUrl} />
                </div>
                {folderMates.length > 0 && (
                  <div className="mt-4">
                    <p className="flex items-center gap-1.5 text-xs text-faint">
                      <Link2 className="h-3.5 w-3.5" /> Also in this folder
                    </p>
                    <div className="mt-2 space-y-1">
                      {folderMates.map((m) => (
                        <MiniRow key={m.key} v={m} onClick={() => onSwitch(m)} />
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="mt-3 text-sm text-muted">No FA link yet — ask the GCMC team for the final files.</p>
            )}
          </section>

          {/* Signed in: edit / remove — pinned to the panel's foot (like its header), so they're
              in reach however long the panel is. */}
          {actions && (
            <div className="sticky bottom-0 z-10 -mx-6 mt-auto flex gap-1.5 border-t border-line bg-card px-6 pb-4 pt-3 lg:-mx-10 lg:px-10 lg:pb-5">
              <button
                type="button"
                onClick={() => actions.edit(video)}
                title={video.standaloneId ? 'Edit video' : 'Edit on its task (opens the task’s assets)'}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink transition hover:border-ink/30 hover:bg-subtle"
              >
                <Pencil className="h-3.5 w-3.5" /> Edit
              </button>
              <button
                type="button"
                onClick={() => actions.remove(video)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-muted transition hover:border-rmit-red/60 hover:bg-rmit-red/5 hover:text-rmit-red"
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove…
              </button>
            </div>
          )}
        </aside>
        {task && (
          <HubTaskModal taskId={taskOpen ? task.id : null} onClose={() => setTaskOpen(false)} />
        )}

      </div>
    </div>,
    document.body,
  )
}

/** Copies `url`; a checkmark confirms it for a moment. */
function CopyLinkButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => setCopied(false), 1600)
    return () => window.clearTimeout(t)
  }, [copied])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      // Older / locked-down browsers: fall back to a hidden text field.
      const ta = document.createElement('textarea')
      ta.value = url
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopied(true)
  }
  return (
    <button
      type="button"
      onClick={() => void copy()}
      title={copied ? 'Copied' : 'Copy link'}
      aria-label={copied ? 'Link copied' : 'Copy link'}
      className={cx(
        'mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition',
        copied ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted hover:bg-card hover:text-ink',
      )}
    >
      {copied ? <Check className="h-4 w-4" strokeWidth={2.75} /> : <Copy className="h-4 w-4" />}
    </button>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-faint">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{children}</dd>
    </>
  )
}

function MiniRow({ v, onClick }: { v: HubVideo; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-xl p-2 text-left transition hover:bg-subtle">
      <img src={ytPoster(v.videoId)} alt="" loading="lazy" className="h-12 w-[84px] shrink-0 rounded-lg object-cover" />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{v.title}</span>
        <span className="block truncate text-xs text-faint">{formatDate(v.date)}</span>
      </span>
    </button>
  )
}
