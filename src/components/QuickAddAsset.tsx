import { useEffect, useRef, useState } from 'react'
import { Loader2, Paperclip } from 'lucide-react'
import { Modal } from './ui/Modal'
import { useStore } from '../data/store'
import { autoAssetName, checkAssetUrl, makeVideo, normalizeLinks, parseVideoUrl, verifyVideo, videoThumb } from '../lib/links'
import { FaLinkInput } from './FaLinkInput'
import { VideoCategoryPicker } from './VideoCategoryChips'
import { VideoSpecsPicker, type Specs } from './VideoSpecs'
import { ClearButton } from './ui/ClearButton'
import { cx, toMessage } from '../lib/format'
import type { AssetLine, Task, VideoShape } from '../types'

/**
 * "Add asset" from the task list's right-click menu: one new asset line saved straight
 * onto the task, without opening the full form. Only the NAME is required (prefilled
 * "Asset n", must be unique on the task); the FA link and a demo video link are
 * optional, but checked when given — the video with its provider as it's typed.
 * Demo IMAGES need the full Assets panel (uploads are tidied up there on cancel).
 */
export function QuickAddAssetModal({
  task,
  onClose,
  onOpenFull,
  focus,
}: {
  task: Task
  onClose: () => void
  onOpenFull: () => void
  /** 'video': opened from "Add video" — the video link field gets the cursor. */
  focus?: 'video'
}) {
  const { tasks, updateTask } = useStore()
  const live = tasks.find((t) => t.id === task.id) ?? task
  const lines = normalizeLinks(live.links).lines
  const [name, setName] = useState(() => autoAssetName(lines, lines.length))
  const [fa, setFa] = useState('')
  const [video, setVideo] = useState('')
  const videoRef = useRef<HTMLInputElement>(null)
  // Videos Hub categories — required (one or more) once a video is given.
  const [cats, setCats] = useState<string[]>([])
  const [specs, setSpecs] = useState<Specs>({ sizes: [], lengths: [] })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const nameTrim = name.trim()
  const dup = !!nameTrim && lines.some((l) => l.name.trim().toLowerCase() === nameTrim.toLowerCase())
  const faCheck = fa.trim() ? checkAssetUrl(fa) : null
  const vParse = video.trim() ? parseVideoUrl(video) : null
  const nameProblem = !nameTrim ? 'Give the asset a name.' : dup ? 'Another asset on this task already has this name.' : null

  // The video is checked with its provider as soon as the link looks right (a short
  // pause after typing), so "Add asset" only ever saves a video that exists.
  const vKey = vParse?.ok ? `${vParse.provider}:${vParse.videoId}` : ''
  const [vCheck, setVCheck] = useState<
    { key: string; state: 'checking' } | { key: string; state: 'ok'; title?: string; thumb?: string; shape?: VideoShape; ratio?: number } | { key: string; state: 'bad'; reason: string } | null
  >(null)
  useEffect(() => {
    if (!vParse?.ok) return setVCheck(null)
    const p = vParse
    let live = true
    setVCheck({ key: vKey, state: 'checking' })
    const t = window.setTimeout(async () => {
      const res = await verifyVideo(p)
      if (!live) return
      setVCheck(res.ok ? { key: vKey, state: 'ok', title: res.title, thumb: res.thumb, shape: res.shape, ratio: res.ratio } : { key: vKey, state: 'bad', reason: res.reason })
    }, 450)
    return () => {
      live = false
      window.clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vKey])
  const vState = vCheck && vCheck.key === vKey ? vCheck : null
  const videoReady = !vParse || (vParse.ok && vState?.state === 'ok')
  const catsMissing = !!vParse && cats.length === 0
  const canSave = !nameProblem && (!faCheck || faCheck.ok) && videoReady && !catsMissing && !saving

  const save = async () => {
    if (!canSave) return
    setSaving(true)
    setError(null)
    try {
      const line: AssetLine = { id: crypto.randomUUID(), name: nameTrim, faUrl: faCheck?.ok ? faCheck.url : '', imageIds: [], videos: [] }
      if (vParse?.ok && vState?.state === 'ok') line.videos = [makeVideo(vParse, { title: vState.title, thumb: vState.thumb, shape: vState.shape, ratio: vState.ratio, categories: cats, ...specs })]
      // Built from the task's CURRENT stored values, so nothing else on it changes.
      const { id, createdAt: _c, updatedAt: _u, createdBy: _b, ...input } = live
      await updateTask(id, { ...input, links: { lines: [...lines, line] } })
      onClose()
    } catch (e) {
      setError(toMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      widthClass="max-w-md"
      title={
        <span className="flex min-w-0 items-center gap-2">
          <Paperclip className="h-4 w-4 shrink-0 text-muted" />
          <span className="truncate">Add asset</span>
        </span>
      }
      footer={
        <>
          <button type="button" className="btn-outline mr-auto" onClick={onOpenFull}>
            Open Assets panel
          </button>
          <button type="button" className="btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="quick-add-asset" className="btn-primary disabled:opacity-40" disabled={!canSave}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {saving ? 'Saving…' : 'Add asset'}
          </button>
        </>
      }
    >
      <form
        id="quick-add-asset"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <p className="truncate text-xs text-muted" title={live.name}>
          To <b className="font-semibold text-ink">{live.name}</b>
        </p>

        <Field label="Asset name" required>
          <input autoFocus={focus !== 'video'} value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} aria-label="Asset name" className={cx('input', nameProblem && 'border-rmit-red')} />
          {nameProblem && <Note bad>{nameProblem}</Note>}
        </Field>

        <Field label="FA link" hint="optional — where the final artwork lives">
          {/* Offers FA links already in use (this task, then others) — shared folders stay identical. */}
          <FaLinkInput value={fa} onChange={setFa} taskId={live.id} localLines={lines} prefix={false} placeholder="https://…sharepoint.com/…" />
        </Field>

        <Field label="Demo video" hint="optional — YouTube or Vimeo link">
          <span className="relative block">
            <input
              ref={videoRef}
              autoFocus={focus === 'video'}
              value={video}
              onChange={(e) => setVideo(e.target.value)}
              placeholder="https://youtu.be/…"
              aria-label="Demo video link"
              className={cx('input', video && 'pr-9', vParse && (!vParse.ok || vState?.state === 'bad') && 'border-rmit-red')}
            />
            {video && (
              <ClearButton
                label="Clear video link"
                onClear={() => {
                  setVideo('')
                  videoRef.current?.focus()
                }}
              />
            )}
          </span>
          {vParse && !vParse.ok && <Note bad>{vParse.reason}</Note>}
          {vParse?.ok && (!vState || vState.state === 'checking') && (
            <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
              <Loader2 className="h-3 w-3 animate-spin" /> Checking with {vParse.provider === 'youtube' ? 'YouTube' : 'Vimeo'}…
            </p>
          )}
          {vState?.state === 'bad' && <Note bad>{vState.reason}</Note>}
          {vParse?.ok && vState?.state === 'ok' && (
            <div className="flex items-center gap-2.5">
              {(() => {
                const thumb = videoThumb({ provider: vParse.provider, videoId: vParse.videoId, thumb: vState.thumb })
                return thumb ? <img src={thumb} alt="" className="h-9 w-16 shrink-0 rounded border border-line object-cover" /> : null
              })()}
              <Note>✓ {vParse.provider === 'youtube' ? 'YouTube' : 'Vimeo'} video found{vState.title ? ` — ${vState.title}` : ''}</Note>
            </div>
          )}
        </Field>

        {vParse && (
          <div className="-mt-1 space-y-1.5">
            <span className="flex items-baseline gap-1.5 text-xs font-semibold text-ink">
              Category<span className="text-rmit-red">*</span>
              <span className="font-normal text-faint">one or more — files the video in VideoView</span>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <VideoCategoryPicker value={cats} onChange={setCats} label="Video categories" />
              <VideoSpecsPicker value={specs} onChange={setSpecs} />
            </div>
          </div>
        )}

        <p className="text-[11px] text-faint">
          Demo images are uploaded in the{' '}
          <button type="button" onClick={onOpenFull} className="font-semibold text-muted underline underline-offset-2 transition hover:text-ink">
            full Assets panel
          </button>
          .
        </p>
        {error && <p className="text-sm font-medium text-rmit-red">{error}</p>}
      </form>
    </Modal>
  )
}

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="flex items-baseline gap-1.5 text-xs font-semibold text-ink">
        {label}
        {required && <span className="text-rmit-red">*</span>}
        {hint && <span className="font-normal text-faint">{hint}</span>}
      </span>
      {children}
    </label>
  )
}

function Note({ bad, children }: { bad?: boolean; children: React.ReactNode }) {
  return <p className={cx('text-[11px] font-medium', bad ? 'text-rmit-red' : 'text-emerald-600 dark:text-emerald-400')}>{children}</p>
}
