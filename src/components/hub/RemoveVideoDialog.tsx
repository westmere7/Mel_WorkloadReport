import { useState } from 'react'
import { Film, Layers, Loader2 } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { useStore } from '../../data/store'
import { cx, toMessage } from '../../lib/format'
import type { HubVideo } from '../../lib/hubVideos'

/**
 * Remove a video from VideoView (signed-in only).
 *  · Added straight to VideoView → it's taken off the list (a confirm).
 *  · On a task's asset line → choose: remove just this video link (the asset line —
 *    its name, FA link and other demos — stays), or remove the whole asset line
 *    (which, like in the task form, also deletes the line's uploaded images).
 * Only the task's asset lines change; nothing on YouTube or SharePoint is touched.
 */
export function RemoveVideoDialog({ video, onClose }: { video: HubVideo | null; onClose: () => void }) {
  const { settings, saveSettings, tasks, updateTask, deleteImage } = useStore()
  const [busy, setBusy] = useState<'video' | 'line' | 'hub' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const task = video?.taskId ? tasks.find((t) => t.id === video.taskId) : undefined
  const line = task && video?.lineId ? task.links?.lines.find((l) => l.id === video.lineId) : undefined
  const others = line ? line.videos.length - 1 + line.imageIds.length : 0
  // "The asset line stays, with its FA link and 2 other demos."
  const keeps = [line?.faUrl && 'its FA link', others && `${others} other demo${others === 1 ? '' : 's'}`].filter(Boolean)
  const keepsDetail = `The asset line stays${keeps.length ? `, with ${keeps.join(' and ')}` : ''}.`

  const close = () => {
    setError(null)
    onClose()
  }
  const run = async (kind: 'video' | 'line' | 'hub', fn: () => Promise<void>) => {
    setBusy(kind)
    setError(null)
    try {
      await fn()
      close()
    } catch (e) {
      setError(toMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const removeStandalone = () =>
    run('hub', async () => {
      await saveSettings({ ...settings, hubVideos: (settings.hubVideos ?? []).filter((v) => v.id !== video!.standaloneId) })
    })

  const removeFromTask = (whole: boolean) =>
    run(whole ? 'line' : 'video', async () => {
      if (!task || !line) throw new Error('This video’s task has changed — reload and try again.')
      // Built from the task's CURRENT stored values, so nothing else on it changes.
      const { id, createdAt: _c, updatedAt: _u, createdBy: _b, ...rest } = task
      const lines = task.links?.lines ?? []
      const dropImages = whole ? new Set(line.imageIds) : new Set<string>()
      const nextLines = whole
        ? lines.filter((l) => l.id !== line.id)
        : lines.map((l) => (l.id === line.id ? { ...l, videos: l.videos.filter((v) => v.id !== video!.entryId) } : l))
      await updateTask(id, {
        ...rest,
        images: (task.images ?? []).filter((i) => !dropImages.has(i.id)),
        links: { ...task.links, lines: nextLines },
      })
      for (const imgId of dropImages) void deleteImage(imgId).catch(() => {})
    })

  return (
    <Modal open={!!video} onClose={close} title="Remove video" widthClass="max-w-lg">
      {video &&
        (video.standaloneId ? (
          <div className="space-y-5">
            <p className="text-sm text-muted">
              Take <b className="font-semibold text-ink">{video.title}</b> off VideoView? It was added here, not on a task. Nothing on YouTube or SharePoint
              is touched.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-outline" onClick={close}>
                Cancel
              </button>
              <button type="button" className="btn-primary" onClick={() => void removeStandalone()} disabled={!!busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Remove
              </button>
            </div>
            {error && <p className="text-sm font-medium text-rmit-red">{error}</p>}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              <b className="font-semibold text-ink">{video.title}</b> is on the task <b className="font-semibold text-ink">{video.taskName}</b>
              {line ? (
                <>
                  , asset line <b className="font-semibold text-ink">{line.name}</b>
                </>
              ) : null}
              . What should go?
            </p>
            <div className="grid gap-2">
              <Choice
                icon={Film}
                title="Just this video link"
                detail={keepsDetail}
                busy={busy === 'video'}
                disabled={!!busy || !line}
                onClick={() => void removeFromTask(false)}
              />
              <Choice
                icon={Layers}
                title={`The whole asset line${line ? ` “${line.name}”` : ''}`}
                detail={`Its name${line?.faUrl ? ', FA link' : ''} and every demo on it${line?.imageIds.length ? ' (uploaded images are deleted)' : ''}.`}
                danger
                busy={busy === 'line'}
                disabled={!!busy || !line}
                onClick={() => void removeFromTask(true)}
              />
            </div>
            <p className="text-[11px] text-faint">Only the task’s assets change — nothing on YouTube or SharePoint is touched.</p>
            {error && <p className="text-sm font-medium text-rmit-red">{error}</p>}
            <div className="flex justify-end">
              <button type="button" className="btn-outline" onClick={close}>
                Cancel
              </button>
            </div>
          </div>
        ))}
    </Modal>
  )
}

function Choice({
  icon: Icon,
  title,
  detail,
  danger,
  busy,
  disabled,
  onClick,
}: {
  icon: typeof Film
  title: string
  detail: string
  danger?: boolean
  busy: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cx(
        'flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left transition disabled:opacity-50',
        danger ? 'border-line hover:border-rmit-red/60 hover:bg-rmit-red/5' : 'border-line hover:border-ink/30 hover:bg-subtle',
      )}
    >
      <span className={cx('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', danger ? 'bg-rmit-red/10 text-rmit-red' : 'bg-subtle text-ink')}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
      </span>
      <span className="min-w-0">
        <span className={cx('block text-sm font-semibold', danger && 'text-rmit-red')}>{title}</span>
        <span className="block text-xs text-muted">{detail}</span>
      </span>
    </button>
  )
}
