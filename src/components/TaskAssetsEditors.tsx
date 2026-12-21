import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, ChevronsUpDown, ExternalLink, FileText, ImagePlus, Loader2, Play, Plus, RotateCcw, Trash2, Video, X } from 'lucide-react'
import type { AssetLine, PublicationInfo, ShowcaseVideo, TaskImage } from '../types'
import { pubSize, pubUrl } from '../lib/publications'
import { AddPdf } from './pub/AddPdf'
import { useStore } from '../data/store'
import { VideoCategoryPicker } from './VideoCategoryChips'
import { VideoSpecsPicker, type Specs } from './VideoSpecs'
import { ClearButton } from './ui/ClearButton'
import { MAX_LINES, MAX_VIDEOS_PER_LINE, autoAssetName, checkAssetUrl, duplicateNames, lineIsEmpty, lineProblems, linkHost, makeVideo, newLine, parseVideoUrl, verifyVideo, videoThumb, youtubeInfo } from '../lib/links'
import { ACCEPTED_IMAGE_TYPES } from '../lib/image'
import { cx } from '../lib/format'
import { faKey } from '../lib/faLinks'
import { FaLinkInput } from './FaLinkInput'
import { ReplaceFaDialog } from './ReplaceFaDialog'

// A task's asset lines, edited in place. Each line is one deliverable: its name, its
// FA (final artwork) link, and its demo — uploaded images and/or YouTube / Vimeo
// links (videos are never uploaded). The FA link is checked as it's typed; a video
// only joins a line once its provider confirms it exists. A video link typed but not
// yet added is reported up (`onPendingChange`) so the form can't save it silently away.

export function AssetLinesEditor({
  lines,
  onChange,
  onRemoveLine,
  images,
  supportsImages,
  imagesLeft,
  maxImages,
  uploading,
  onUpload,
  onRemoveImage,
  onOpenImage,
  onPendingChange,
  showProblems,
  taskId,
  autoPickLineId,
}: {
  lines: AssetLine[]
  onChange: (next: AssetLine[]) => void
  /** This line opens its image picker as it appears (right-click → Add asset → Add image). */
  autoPickLineId?: string | null
  /** The task being edited (undefined for a new one) — for shared-FA lookups. */
  taskId?: string
  /** Remove a whole line (the form also drops its uploaded images). */
  onRemoveLine: (lineId: string) => void
  /** The task's uploaded images — lines reference them by id. */
  images: TaskImage[]
  supportsImages: boolean
  /** Image slots left on the task (uploads in flight included). */
  imagesLeft: number
  maxImages: number
  /** Uploads in flight, per line id. */
  uploading: Record<string, number>
  onUpload: (lineId: string, files: FileList) => void
  onRemoveImage: (lineId: string, imageId: string) => void
  onOpenImage: (url: string) => void
  onPendingChange: (pending: boolean) => void
  /** Highlight missing names / bad links (after a Done or Save attempt). */
  showProblems: boolean
}) {
  const pending = useRef(new Set<string>())
  const setPending = useCallback(
    (id: string, on: boolean) => {
      const had = pending.current.has(id)
      if (on === had) return
      if (on) pending.current.add(id)
      else pending.current.delete(id)
      onPendingChange(pending.current.size > 0)
    },
    [onPendingChange],
  )
  const update = (id: string, patch: Partial<AssetLine>) => onChange(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  const imgById = new Map(images.map((i) => [i.id, i]))
  // Lines the task already had open collapsed (a one-row summary); new ones open expanded.
  // (The line made by "Add image" always starts open — its picker lives inside it.)
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(lines.filter((l) => !lineIsEmpty(l) && l.id !== autoPickLineId).map((l) => l.id)))
  const toggle = (id: string) =>
    setCollapsed((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const allCollapsed = lines.length > 0 && lines.every((l) => collapsed.has(l.id))
  const dupNames = duplicateNames(lines)
  // "Replace everywhere" for a shared FA link (the FA field offers it).
  const [replaceFrom, setReplaceFrom] = useState<string | null>(null)

  return (
    <div className="space-y-3">
      {replaceFrom && (
        <ReplaceFaDialog
          fromUrl={replaceFrom}
          taskId={taskId}
          localLines={lines}
          onApplyLocal={(to) => {
            const key = faKey(replaceFrom)
            onChange(lines.map((l) => (faKey(l.faUrl) === key ? { ...l, faUrl: to } : l)))
          }}
          onClose={() => setReplaceFrom(null)}
        />
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pb-1">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-lg font-bold text-ink">
            Assets
            {lines.length > 0 && (
              <span className="rounded-full border border-line px-2 py-px text-xs font-semibold text-muted">{lines.length}</span>
            )}
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            One line per deliverable. Only the <b className="font-semibold text-ink">name</b> is required — add its{' '}
            <b className="font-semibold text-ink">FA link</b> (where the final artwork lives) and a demo when you have them. Only links
            are kept, never the artwork.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {supportsImages && (
            <span className="text-[11px] text-faint">
              {maxImages - imagesLeft}/{maxImages} images used
            </span>
          )}
          {lines.length > 1 && (
            <button
              type="button"
              onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(lines.map((l) => l.id)))}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted transition hover:text-ink"
            >
              <ChevronsUpDown className="h-3.5 w-3.5" />
              {allCollapsed ? 'Expand all' : 'Collapse all'}
            </button>
          )}
        </div>
      </div>

      {lines.length === 0 && <p className="rounded-xl bg-subtle px-4 py-3 text-sm text-muted">No asset lines yet.</p>}

      {lines.map((l, i) => (
        <LineCard
          key={l.id}
          autoPick={l.id === autoPickLineId}
          index={i}
          line={l}
          taskId={taskId}
          allLines={lines}
          onReplaceFa={setReplaceFrom}
          autoName={autoAssetName(lines, i, l.id)}
          duplicate={dupNames.has(l.name.trim().toLowerCase())}
          collapsed={collapsed.has(l.id)}
          onToggle={() => toggle(l.id)}
          update={(patch) => update(l.id, patch)}
          onRemove={() => onRemoveLine(l.id)}
          images={l.imageIds.map((id) => imgById.get(id)).filter((x): x is TaskImage => !!x)}
          canUpload={supportsImages && imagesLeft > 0}
          uploadHint={!supportsImages ? 'Image upload needs Supabase' : imagesLeft <= 0 ? `All ${maxImages} image slots on this task are used` : 'Upload demo images'}
          uploading={uploading[l.id] ?? 0}
          onUpload={(files) => onUpload(l.id, files)}
          onRemoveImage={(imgId) => onRemoveImage(l.id, imgId)}
          onOpenImage={onOpenImage}
          setPending={setPending}
          showProblems={showProblems}
        />
      ))}

      {lines.length < MAX_LINES && (
        <button
          type="button"
          onClick={() => onChange([...lines, newLine(lines)])}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-line py-2.5 text-sm font-semibold text-muted transition hover:border-navy-300 hover:text-ink"
        >
          <Plus className="h-4 w-4" /> Add asset line
        </button>
      )}
    </div>
  )
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * A collapsed asset line's one row — the essentials, each usable without opening the
 * line: the name (click to expand), the FA link (opens the final artwork), the first
 * few demos (open the image / video) and what the demo holds. Shared by the task form
 * and the read-only task view.
 */
/** Demo tiles on an asset line: one width for images and videos alike. */
const TILE = 'w-[156px] shrink-0'
const TILE_REMOVE =
  'absolute right-1 top-1 rounded-md bg-black/55 p-0.5 text-white opacity-0 transition hover:bg-black/75 focus-visible:opacity-100 group-hover:opacity-100'

export function LineSummary({
  line,
  images,
  onToggle,
  onOpenImage,
}: {
  line: AssetLine
  /** This line's images, resolved. */
  images: TaskImage[]
  onToggle: () => void
  onOpenImage: (url: string) => void
}) {
  const fa = line.faUrl.trim() ? checkAssetUrl(line.faUrl) : null
  const SHOW = 4
  const shownImgs = images.slice(0, SHOW)
  const shownVids = line.videos.slice(0, Math.max(0, SHOW - shownImgs.length))
  const more = images.length + line.videos.length - shownImgs.length - shownVids.length
  const pdfs = line.publications ?? []
  const counts = [images.length && plural(images.length, 'image'), line.videos.length && plural(line.videos.length, 'video'), pdfs.length && plural(pdfs.length, 'PDF')]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <button
        type="button"
        onClick={onToggle}
        title="Expand"
        className={cx('min-w-0 flex-1 truncate py-1 text-left text-sm font-semibold', line.name.trim() ? 'text-ink' : 'italic text-faint')}
      >
        {line.name.trim() || 'Untitled asset'}
      </button>
      {fa?.ok ? (
        <a
          href={fa.url}
          target="_blank"
          rel="noopener noreferrer"
          title={`Final artwork — ${fa.url}`}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-subtle px-1.5 py-px text-[11px] font-semibold text-ink transition hover:border-brand-300 hover:bg-card"
        >
          <span className="text-[10px] font-bold text-muted">FA</span>
          {linkHost(fa.url)}
          <ExternalLink className="h-3 w-3 text-muted" />
        </a>
      ) : fa ? (
        <span className="shrink-0 rounded-md border border-rmit-red/40 px-1.5 py-px text-[11px] font-semibold text-rmit-red">FA link invalid</span>
      ) : (
        <span className="shrink-0 text-[11px] text-faint">No FA link</span>
      )}
      <span className="flex shrink-0 items-center gap-1">
        {/* PDFs: the default's cover (the line is a publication). */}
        {pdfs[0] && (
          <a href={pubUrl(pdfs[0].file)} target="_blank" rel="noopener noreferrer" title={`${pdfs[0].language} PDF`} className="shrink-0">
            <img src={pubUrl(pdfs[0].cover)} alt="" loading="lazy" className="h-7 w-5 rounded border border-line object-cover" />
          </a>
        )}
        {shownImgs.map((img) => (
          <button key={img.id} type="button" onClick={() => onOpenImage(img.url)} title="View larger" className="shrink-0">
            <img src={img.url} alt="" loading="lazy" className="h-7 w-7 cursor-zoom-in rounded border border-line object-cover" />
          </button>
        ))}
        {shownVids.map((v) => {
          const t = videoThumb(v)
          return (
            <a
              key={v.id}
              href={v.url}
              target="_blank"
              rel="noopener noreferrer"
              title={v.title ?? `Watch on ${v.provider === 'youtube' ? 'YouTube' : 'Vimeo'}`}
              className="relative flex h-7 w-12 shrink-0 items-center justify-center overflow-hidden rounded border border-line bg-black/80 text-white"
            >
              {t && <img src={t} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
              <Play className="relative h-3 w-3 fill-current drop-shadow" />
            </a>
          )
        })}
        {more > 0 && <span className="text-[11px] font-semibold text-muted">+{more}</span>}
        <span className="ml-1 w-[7.5rem] truncate text-[11px] text-muted" title={counts || 'No demo'}>
          {counts || 'No demo'}
        </span>
      </span>
    </div>
  )
}

function LineCard({
  autoPick,
  index,
  line,
  taskId,
  allLines,
  onReplaceFa,
  autoName,
  duplicate,
  collapsed,
  onToggle,
  update,
  onRemove,
  images,
  canUpload,
  uploadHint,
  uploading,
  onUpload,
  onRemoveImage,
  onOpenImage,
  setPending,
  showProblems,
}: {
  index: number
  line: AssetLine
  taskId?: string
  /** Every line of the task as it stands in the form (for shared-FA lookups). */
  allLines: AssetLine[]
  onReplaceFa: (url: string) => void
  /** The "Asset n" name this line falls back to when its name is cleared. */
  autoName: string
  /** Another line on the task has the same name. */
  duplicate: boolean
  collapsed: boolean
  onToggle: () => void
  update: (patch: Partial<AssetLine>) => void
  onRemove: () => void
  images: TaskImage[]
  canUpload: boolean
  uploadHint: string
  uploading: number
  onUpload: (files: FileList) => void
  onRemoveImage: (imageId: string) => void
  onOpenImage: (url: string) => void
  /** Stable (parent useCallback) — keyed by line id so the effects below don't re-run each render. */
  setPending: (lineId: string, on: boolean) => void
  showProblems: boolean
  autoPick?: boolean
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  // Opened from "Add image": the picker opens straight away (the menu click still counts as
  // the user's go-ahead). Without image uploads (local mode) the new line just waits.
  useEffect(() => {
    if (autoPick && canUpload) fileRef.current?.click()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [videoOpen, setVideoOpen] = useState(false)
  // PDFs (PublicationShelf): the panel shows once the line has one, or "PDF" is pressed.
  const [pdfOpen, setPdfOpen] = useState(false)
  const [vUrl, setVUrl] = useState('')
  const vRef = useRef<HTMLInputElement>(null)
  const [vErr, setVErr] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  // Videos Hub categories for the video being added (required, one or more).
  const [vCats, setVCats] = useState<string[]>([])
  const [vCatsMissing, setVCatsMissing] = useState(false)
  const [vSpecs, setVSpecs] = useState<Specs>({ sizes: [], lengths: [] })

  const lineId = line.id
  useEffect(() => setPending(lineId, vUrl.trim().length > 0 || checking), [lineId, vUrl, checking, setPending])
  useEffect(() => () => setPending(lineId, false), [lineId, setPending])

  const fa = line.faUrl.trim() ? checkAssetUrl(line.faUrl) : null
  const nameMissing = showProblems && !line.name.trim() && !lineIsEmpty(line)
  const parsed = vUrl.trim() ? parseVideoUrl(vUrl) : null
  const videosFull = line.videos.length >= MAX_VIDEOS_PER_LINE
  // Never fold away something that needs attention: a flagged problem, or a video link mid-entry.
  const mustShow = (showProblems && lineProblems([line]).length > 0) || duplicate || vUrl.trim().length > 0 || checking
  const open = !collapsed || mustShow

  const addVideo = async () => {
    const p = parseVideoUrl(vUrl)
    if (!p.ok) return setVErr(p.reason)
    if (line.videos.some((v) => v.provider === p.provider && v.videoId === p.videoId)) return setVErr('That video is already on this line.')
    if (vCats.length === 0) return setVCatsMissing(true)
    setChecking(true)
    setVErr(null)
    const res = await verifyVideo(p)
    setChecking(false)
    if (!res.ok) return setVErr(res.reason)
    update({ videos: [...line.videos, makeVideo(p, { title: res.title, thumb: res.thumb, shape: res.shape, ratio: res.ratio, categories: vCats, ...vSpecs })] })
    setVUrl('')
    setVCats([])
    setVSpecs({ sizes: [], lengths: [] })
    setVCatsMissing(false)
    setVideoOpen(false)
  }
  const setVideoCats = (id: string, categories: string[]) =>
    update({ videos: line.videos.map((v) => (v.id === id ? { ...v, categories } : v)) })
  const removeVideo = (v: ShowcaseVideo) => update({ videos: line.videos.filter((x) => x.id !== v.id) })

  // The line's two actions, always at the end of its first row — boxed so they read as buttons.
  const iconBtn = (big: boolean) =>
    cx('flex shrink-0 items-center justify-center rounded-md text-muted transition hover:bg-card hover:text-ink', big ? 'h-[42px] w-8' : 'h-8 w-8')
  // Adding demo material is the line's main action — these two stand out from the inputs.
  const demoBtn =
    'inline-flex h-[42px] shrink-0 items-center gap-1.5 rounded-xl border border-navy-100 bg-navy-50 px-3 text-xs font-semibold text-rmit-navy transition hover:border-navy-300 hover:bg-navy-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:bg-white/20'
  const demoCount = images.length + line.videos.length
  const numberBadge = (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line bg-card text-[11px] font-bold text-muted">
      {index + 1}
    </span>
  )
  const chevron = (big: boolean) => (
    <button
      type="button"
      onClick={onToggle}
      disabled={mustShow}
      aria-expanded={open}
      title={mustShow ? 'Fix this line before collapsing it' : open ? 'Collapse' : 'Expand'}
      className={cx(iconBtn(big), 'disabled:cursor-not-allowed disabled:opacity-40')}
    >
      <ChevronDown className={cx('h-4 w-4 transition-transform', !open && '-rotate-90')} />
    </button>
  )
  const removeBtn = (big: boolean) => (
    <button
      type="button"
      onClick={onRemove}
      title="Remove this line (and its demo images)"
      className={cx(iconBtn(big), 'hover:text-rmit-red')}
    >
      <Trash2 className="h-4 w-4" />
    </button>
  )
  return (
    // The line sits on a tinted panel so its white / dark inputs read as fields inside it,
    // not as more of the same surface.
    <div className={cx('rounded-xl border border-line bg-subtle', open ? 'p-3' : 'px-3 py-1.5')}>
      {/* Collapsed: one summary row — click it to open the line. */}
      {!open && (
        <div className="flex min-w-0 items-center gap-2">
          {numberBadge}
          <LineSummary line={line} images={images} onToggle={onToggle} onOpenImage={onOpenImage} />
          <div className="flex shrink-0 items-center gap-0.5">
            {chevron(false)}
            {removeBtn(false)}
          </div>
        </div>
      )}

      {/* Expanded (kept mounted while collapsed, so a half-typed video link survives). */}
      <div className={cx(!open && 'hidden')}>
      {/* Name · FA link · Image / Video link · collapse · remove */}
      <div className="flex items-start gap-2">
        <span className="mt-[9px]">{numberBadge}</span>
        <input
          value={line.name}
          onChange={(e) => update({ name: e.target.value })}
          // Cleared and left empty → back to its automatic "Asset n" name.
          onBlur={() => {
            if (!line.name.trim()) update({ name: autoName })
          }}
          placeholder={autoName}
          aria-label="Asset name"
          className={cx('input w-36 shrink-0 font-semibold sm:w-52', (nameMissing || duplicate) && 'border-rmit-red')}
        />
        <div className="min-w-0 flex-1">
          <FaLinkInput
            value={line.faUrl}
            onChange={(faUrl) => update({ faUrl })}
            taskId={taskId}
            localLines={allLines}
            lineId={line.id}
            onReplaceEverywhere={fa?.ok ? () => onReplaceFa(fa.url) : undefined}
          />
        </div>
        <button type="button" disabled={!canUpload} onClick={() => fileRef.current?.click()} title={uploadHint} className={demoBtn}>
          <ImagePlus className="h-4 w-4" />
          <span className="hidden md:inline">Image</span>
        </button>
        <button
          type="button"
          disabled={videosFull || videoOpen}
          onClick={() => setVideoOpen(true)}
          title={videosFull ? `Up to ${MAX_VIDEOS_PER_LINE} videos per line` : "Add a YouTube or Vimeo link (videos aren't uploaded)"}
          className={demoBtn}
        >
          <Video className="h-4 w-4" />
          <span className="hidden md:inline">Video link</span>
        </button>
        <button
          type="button"
          disabled={pdfOpen || (line.publications?.length ?? 0) > 0}
          onClick={() => setPdfOpen(true)}
          title="Add a PDF — this line becomes a publication on PublicationShelf"
          className={demoBtn}
        >
          <FileText className="h-4 w-4" />
          <span className="hidden md:inline">PDF</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES}
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) onUpload(e.target.files)
            e.target.value = ''
          }}
        />
        <div className="flex shrink-0 items-center gap-0.5">
          {chevron(true)}
          {removeBtn(true)}
        </div>
      </div>
      {nameMissing && <p className="ml-8 mt-1 text-[11px] font-medium text-rmit-red">Give this line a name.</p>}
      {duplicate && <p className="ml-8 mt-1 text-[11px] font-medium text-rmit-red">Another line on this task already has this name.</p>}

      {/* Demo: the line's images and videos as equal tiles (added with the buttons above).
          A video's VideoView category sits right under its own thumbnail. */}
      {demoCount + uploading > 0 && (
        <div className="ml-8 mt-3 flex flex-wrap items-start gap-3">
          {images.map((img) => (
            <div key={img.id} className={cx(TILE, 'group relative overflow-hidden rounded-xl border border-line bg-subtle')}>
              <img src={img.url} alt="" loading="lazy" onClick={() => onOpenImage(img.url)} className="aspect-video w-full cursor-zoom-in object-cover" />
              <button type="button" onClick={() => onRemoveImage(img.id)} title="Remove image" className={TILE_REMOVE}>
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          {Array.from({ length: uploading }).map((_, i) => (
            <div key={`up-${i}`} className={cx(TILE, 'flex aspect-video items-center justify-center rounded-xl border border-line bg-subtle')}>
              <Loader2 className="h-4 w-4 animate-spin text-muted" />
            </div>
          ))}
          {line.videos.map((v, i) => {
            const thumb = videoThumb(v)
            return (
              <div key={v.id} className={TILE}>
                <div className="group relative aspect-video overflow-hidden rounded-xl border border-line bg-black/80">
                  <a href={v.url} target="_blank" rel="noopener noreferrer" title={v.title ?? v.url} className="block h-full w-full">
                    {thumb && <img src={thumb} alt="" loading="lazy" className="h-full w-full object-cover" />}
                    <span className="absolute inset-0 flex items-center justify-center">
                      <span className="rounded-full bg-black/60 p-1.5 text-white">
                        <Play className="h-3 w-3 fill-current" />
                      </span>
                    </span>
                  </a>
                  <button type="button" onClick={() => removeVideo(v)} title="Remove video" className={TILE_REMOVE}>
                    <X className="h-3 w-3" />
                  </button>
                </div>
                <div className="mt-1.5 space-y-1">
                  <VideoCategoryPicker
                    block
                    value={v.categories ?? []}
                    onChange={(c) => setVideoCats(v.id, c)}
                    invalid={showProblems}
                    label={line.videos.length > 1 ? `Video ${i + 1} categories` : 'Video categories'}
                  />
                  <VideoSpecsPicker
                    block
                    value={{ sizes: v.sizes ?? [], lengths: v.lengths ?? [] }}
                    onChange={(sp) => update({ videos: line.videos.map((x) => (x.id === v.id ? { ...x, sizes: sp.sizes, lengths: sp.lengths } : x)) })}
                    label={line.videos.length > 1 ? `Video ${i + 1} other versions` : 'Other versions'}
                  />
                  <VideoDescription
                    videoId={v.provider === 'youtube' ? v.videoId : undefined}
                    value={v.description ?? ''}
                    onChange={(d) => update({ videos: line.videos.map((x) => (x.id === v.id ? { ...x, description: d || undefined } : x)) })}
                  />
                </div>
              </div>
            )
          })}
          {/* Placeholder for the next video — opens the link row below (same as "Video link"). */}
          {!videosFull && !videoOpen && (
            <button
              type="button"
              onClick={() => setVideoOpen(true)}
              title="Add a YouTube or Vimeo link (videos aren't uploaded)"
              className={cx(
                TILE,
                'flex aspect-video flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-line text-xs font-semibold text-muted transition hover:border-ink/30 hover:bg-card hover:text-ink',
              )}
            >
              <Plus className="h-4 w-4" />
              Add video
            </button>
          )}
        </div>
      )}

      {/* PDFs: this line is a publication (PublicationShelf) — its language versions and details. */}
      {((line.publications?.length ?? 0) > 0 || pdfOpen) && <PublicationPanel line={line} update={update} onEmpty={() => setPdfOpen(false)} />}

      {videoOpen && (
        <div className="ml-8 mt-2 space-y-1">
          <div className="flex flex-wrap gap-2">
            <span className="relative flex min-w-[14rem] flex-1">
            <input
              ref={vRef}
              autoFocus
              value={vUrl}
              onChange={(e) => {
                setVUrl(e.target.value)
                setVErr(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void addVideo()
                }
              }}
              placeholder="YouTube or Vimeo link — https://youtu.be/…"
              aria-label="Video link"
              className={cx('input w-full py-1.5 text-sm', vUrl && 'pr-9', parsed && !parsed.ok && 'border-rmit-red')}
            />
            {vUrl && (
              <ClearButton
                label="Clear video link"
                onClear={() => {
                  setVUrl('')
                  setVErr(null)
                  vRef.current?.focus()
                }}
              />
            )}
            </span>
            <VideoCategoryPicker
              value={vCats}
              onChange={(c) => {
                setVCats(c)
                if (c.length) setVCatsMissing(false)
              }}
              invalid={vCatsMissing}
              label="New video categories"
            />
            <VideoSpecsPicker value={vSpecs} onChange={setVSpecs} label="New video other versions" />
            <button type="button" onClick={() => void addVideo()} disabled={!parsed?.ok || checking} className="btn-primary shrink-0 py-1.5 text-sm disabled:opacity-40">
              {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {checking ? 'Checking…' : 'Check & add'}
            </button>
            <button
              type="button"
              onClick={() => {
                setVUrl('')
                setVErr(null)
                setVCats([])
                setVCatsMissing(false)
                setVideoOpen(false)
              }}
              title="Cancel"
              className="shrink-0 rounded-md p-1.5 text-muted transition hover:bg-subtle hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {(vErr || parsed) && (
            <p className={cx('text-[11px] font-medium', vErr || (parsed && !parsed.ok) ? 'text-rmit-red' : 'text-muted')}>
              {vErr ??
                (parsed && !parsed.ok
                  ? parsed.reason
                  : `${parsed?.ok && parsed.provider === 'vimeo' ? 'Vimeo' : 'YouTube'} video — it will be checked before it's added.`)}
            </p>
          )}
          {vCatsMissing && <p className="text-[11px] font-medium text-rmit-red">Pick at least one category — it files the video in VideoView.</p>}
        </div>
      )}
      </div>
    </div>
  )
}

/**
 * A line's PDFs (PublicationShelf): one publication, each PDF a language version — the first
 * is the default. Edit the languages, the order, and the publication's details; remove a PDF.
 * (Adding PDFs comes with uploads.)
 */
function PublicationPanel({ line, update, onEmpty }: { line: AssetLine; update: (patch: Partial<AssetLine>) => void; onEmpty?: () => void }) {
  const pubs = line.publications ?? []
  const info = line.publication ?? {}
  const setInfo = (patch: Partial<PublicationInfo>) => {
    const next = { ...info, ...patch }
    for (const k of Object.keys(next) as (keyof PublicationInfo)[]) if (next[k] === undefined || next[k] === '') delete next[k]
    update({ publication: next })
  }
  const setFile = (id: string, language: string) => update({ publications: pubs.map((p) => (p.id === id ? { ...p, language } : p)) })
  const makeDefault = (id: string) => update({ publications: [...pubs.filter((p) => p.id === id), ...pubs.filter((p) => p.id !== id)] })
  const remove = (id: string) => {
    const left = pubs.filter((p) => p.id !== id)
    update({ publications: left })
    if (!left.length) onEmpty?.()
  }
  // Typed as text, kept as a list (committed on leaving the field).
  const [langs, setLangs] = useState((info.otherLanguages ?? []).join(', '))
  useEffect(() => setLangs((info.otherLanguages ?? []).join(', ')), [line.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const field = 'h-9 w-full rounded-lg border border-line bg-card px-2.5 text-sm text-ink outline-none placeholder:text-faint focus:border-ink/40'
  // PublicationShelf's categories (its Settings).
  const { settings } = useStore()
  const cats = settings.publicationView?.categories ?? []

  return (
    <div className="ml-8 mt-3 rounded-xl border border-line bg-card p-3">
      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-faint">
        Publication · {pubs.length} PDF{pubs.length === 1 ? '' : 's'}
        {pubs.length === 0 && <span className="ml-2 font-medium normal-case tracking-normal">— upload a PDF; each one is a language version</span>}
      </p>
      <div className="mt-2.5 flex flex-wrap items-start gap-3">
        {pubs.map((p, i) => (
          <div key={p.id} className="w-[104px]">
            <div className="group relative aspect-[640/906] overflow-hidden rounded-lg border border-line bg-subtle">
              <a href={pubUrl(p.file)} target="_blank" rel="noopener noreferrer" title="Open the PDF" className="block h-full w-full">
                <img src={pubUrl(p.cover)} alt="" loading="lazy" className="h-full w-full object-cover" />
              </a>
              {i === 0 && pubs.length > 1 && (
                <span className="absolute left-1 top-1 rounded bg-black/65 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">Default</span>
              )}
              <button type="button" onClick={() => remove(p.id)} title="Remove this PDF" aria-label={`Remove the ${p.language} PDF`} className={TILE_REMOVE}>
                <X className="h-3 w-3" />
              </button>
            </div>
            <input
              value={p.language}
              onChange={(e) => setFile(p.id, e.target.value)}
              aria-label={`Language of PDF ${i + 1}`}
              className="mt-1.5 h-8 w-full rounded-lg border border-line bg-subtle px-2 text-xs font-semibold text-ink outline-none focus:border-ink/40"
            />
            <p className="mt-1 text-[10px] text-faint">
              {p.pages} pages · {pubSize(p.bytes)}
            </p>
            {i > 0 && (
              <button type="button" onClick={() => makeDefault(p.id)} className="mt-0.5 text-[11px] font-semibold text-muted underline decoration-line underline-offset-2 hover:text-ink">
                Make default
              </button>
            )}
          </div>
        ))}
        {/* Upload another language version (cover made from page 1). */}
        <AddPdf title={line.name} defaultLanguage={pubs.length ? '' : 'English'} onAdded={(f) => update({ publications: [...pubs, f] })} />
      </div>
      {cats.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-semibold text-faint">Categories</span>
          {cats.map((c) => {
            const on = info.categories?.includes(c.id) ?? false
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => setInfo({ categories: on ? (info.categories ?? []).filter((x) => x !== c.id) : [...(info.categories ?? []), c.id] })}
                className={cx('rounded-full px-2.5 py-1 text-xs font-semibold transition', on ? 'bg-ink text-card' : 'bg-subtle text-muted hover:text-ink')}
              >
                {c.name}
              </button>
            )
          })}
        </div>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-[7rem_minmax(0,1fr)]">
        <textarea
          value={info.description ?? ''}
          onChange={(e) => setInfo({ description: e.target.value })}
          rows={2}
          placeholder="A line or two about it (shown on PublicationShelf)"
          aria-label="Publication description"
          className="w-full resize-y rounded-lg border border-line bg-card px-2.5 py-2 text-sm text-ink outline-none placeholder:text-faint focus:border-ink/40 sm:col-span-2"
        />
        <input
          type="number"
          inputMode="numeric"
          value={info.year ?? ''}
          onChange={(e) => setInfo({ year: e.target.value ? Number(e.target.value) : undefined })}
          placeholder="Year"
          title="The year it's for — empty: the task's year"
          aria-label="Publication year"
          className={cx(field, '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none')}
        />
        <input
          value={info.audience ?? ''}
          onChange={(e) => setInfo({ audience: e.target.value })}
          placeholder="Who it's for — e.g. International, Domestic"
          aria-label="Publication audience"
          className={field}
        />
        <input
          value={langs}
          onChange={(e) => setLangs(e.target.value)}
          onBlur={() => {
            const list = [...new Set(langs.split(',').map((x) => x.trim()).filter(Boolean))]
            setLangs(list.join(', '))
            setInfo({ otherLanguages: list.length ? list : undefined })
          }}
          placeholder="Other languages in the FA folder (not uploaded) — e.g. Vietnamese, Thai"
          aria-label="Other languages in the FA folder"
          className={cx(field, 'sm:col-span-2')}
        />
      </div>
    </div>
  )
}

/**
 * A video's description in VideoView: YouTube's own, unless the video has its own (e.g. a
 * stakeholder's wording). A one-line button like the pickers above it; the editor opens beside it.
 */
function VideoDescription({ videoId, value, onChange }: { videoId?: string; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [yt, setYt] = useState<string | null>(null) // null = not loaded yet
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const W = 420
  const H = 300
  const own = value.trim() !== ''

  useEffect(() => {
    if (!open || yt !== null) return
    if (!videoId) return setYt('')
    let live = true
    void youtubeInfo(videoId).then((i) => live && setYt(i?.description ?? ''))
    return () => {
      live = false
    }
  }, [open, videoId, yt])
  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const place = () => {
      const r = btn.current!.getBoundingClientRect()
      const left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8))
      const top = r.bottom + 4 + H > window.innerHeight && r.top - 4 - H > 8 ? r.top - 4 - H : r.bottom + 4
      setPos({ left, top })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => {
      const t = e.target as Node
      if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation() // close this, not the dialog behind it
      setOpen(false)
      btn.current?.focus()
    }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={own ? value : 'VideoView shows the YouTube description — click to write your own'}
        className={cx(
          'flex h-8 w-full min-w-0 items-center gap-1.5 rounded-lg border bg-card pl-2.5 pr-1.5 text-xs transition',
          open ? 'border-ink/40 text-ink' : 'border-line hover:border-ink/30',
        )}
      >
        <span className={cx('truncate', own ? 'font-medium text-ink' : 'text-muted')}>{own ? 'Own description' : 'YouTube description'}</span>
        <ChevronDown className={cx('ml-auto h-3.5 w-3.5 shrink-0 text-faint transition-transform', open && 'rotate-180')} />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={pop}
            role="dialog"
            aria-label="Video description"
            style={{ left: pos.left, top: pos.top, width: W }}
            className="fixed z-[70] rounded-xl border border-line bg-card p-3 shadow-lg"
          >
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[13px] font-semibold text-ink">Description in VideoView</p>
              <p className="text-[11px] text-faint">{own ? 'Own — replaces YouTube’s' : 'Showing YouTube’s'}</p>
            </div>
            <textarea
              value={value}
              onChange={(e) => onChange(e.target.value)}
              rows={7}
              autoFocus={own}
              aria-label="Own description"
              placeholder={yt === null ? 'Loading YouTube’s description…' : yt || 'No YouTube description — write one here'}
              className="input mt-2 w-full resize-y text-[13px] leading-relaxed placeholder:text-faint"
            />
            <div className="mt-2 flex items-center gap-2">
              <p className="mr-auto text-[11px] text-muted">{own ? 'Clear it to go back to YouTube’s.' : 'Type to write your own.'}</p>
              {!own && !!yt && (
                <button type="button" onClick={() => onChange(yt)} className="btn-ghost h-7 px-2.5 text-xs">
                  Edit YouTube’s
                </button>
              )}
              {own && (
                <button type="button" onClick={() => onChange('')} className="btn-ghost h-7 px-2.5 text-xs">
                  <RotateCcw className="h-3.5 w-3.5" /> Use YouTube’s
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
