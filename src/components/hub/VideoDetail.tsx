import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ExternalLink, FolderOpen, Link2, X } from 'lucide-react'
import { ytPoster } from '../../lib/youtube'
import { sameFolder, type HubVideo } from '../../lib/hubVideos'
import { labelFromUrl, linkHost } from '../../lib/links'
import { formatDate } from '../../lib/format'

/**
 * One video, as large as the screen allows, with its details beside it — opened from
 * the Videos Hub. Here the viewer is WATCHING, so it's YouTube's normal player with
 * its own controls (the cover and hover previews are the ones kept chrome-free).
 */
export function VideoDetail({ video, all, onSwitch, onClose }: { video: HubVideo; all: HubVideo[]; onSwitch: (v: HubVideo) => void; onClose: () => void }) {
  // Esc closes (the player keeps its own keys while it has focus).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const folderMates = sameFolder(all, video)
  const more = all.filter((v) => v.category === video.category && v.key !== video.key && !folderMates.includes(v)).slice(0, 3)
  const meta = [formatDate(video.date), video.campaign, video.squad].filter(Boolean)
  const src = `https://www.youtube-nocookie.com/embed/${video.videoId}?autoplay=1&rel=0&modestbranding=1&playsinline=1`

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-3 backdrop-blur-md sm:p-5" onClick={onClose}>
      <div
        role="dialog"
        aria-label={video.title}
        onClick={(e) => e.stopPropagation()}
        // Sized by the screen's height: the player gets the full height, the details 400px.
        className="relative flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-black text-ink shadow-2xl lg:w-[min(100%,calc((100vh-2.5rem)*16/9+400px))] lg:flex-row"
      >
        {/* ── The video ── */}
        <div className="flex min-w-0 flex-1 items-center bg-black">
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
        {/* The dialog itself is black (no border): the video's rounded edges meet black, never a light fringe. */}
        <aside className="flex min-h-0 shrink-0 flex-col gap-7 overflow-y-auto bg-card p-7 lg:w-[400px] lg:p-8">
          <div className="pr-8">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-md bg-subtle px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide">{video.category}</span>
              {video.demo && <span className="rounded-md bg-subtle px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-faint">Demo</span>}
            </div>
            <h2 className="mt-3 text-[1.7rem] font-black leading-tight tracking-tight">{video.title}</h2>
            <p className="mt-2 text-sm text-muted">{meta.join('  ·  ')}</p>
            {video.description && <p className="mt-4 text-[15px] leading-relaxed text-ink">{video.description}</p>}
            {video.people.length > 0 && (
              <p className="mt-4 text-sm text-muted">
                Made by <span className="text-ink">{video.people.join(', ')}</span>
              </p>
            )}
          </div>

          {/* What stakeholders came for: where the final files are. */}
          <section>
            <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-faint">Final artwork</h3>
            {video.faUrl ? (
              <>
                <a
                  href={video.faUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={video.faUrl}
                  className="mt-3 flex items-center gap-3 rounded-xl bg-ink px-4 py-3 text-card transition hover:opacity-90"
                >
                  <FolderOpen className="h-5 w-5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{labelFromUrl(video.faUrl)}</span>
                    <span className="block text-xs font-medium opacity-60">Open in {linkHost(video.faUrl)}</span>
                  </span>
                  <ExternalLink className="h-4 w-4 shrink-0 opacity-50" />
                </a>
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
              <p className="mt-3 rounded-xl bg-subtle px-4 py-3 text-sm text-muted">No FA link yet — ask the GCMC team for the final files.</p>
            )}
          </section>

          {more.length > 0 && (
            <section>
              <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-faint">More like this</h3>
              <div className="mt-2 space-y-1">
                {more.map((m) => (
                  <MiniRow key={m.key} v={m} onClick={() => onSwitch(m)} />
                ))}
              </div>
            </section>
          )}
        </aside>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-subtle text-muted transition hover:text-ink"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
    </div>,
    document.body,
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
