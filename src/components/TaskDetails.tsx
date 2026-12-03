import { useState } from 'react'
import { CalendarClock, Star } from 'lucide-react'
import { Badge, toneForLabel } from './ui/Badge'
import { ImageLightbox } from './ui/ImageLightbox'
import { MondayWorkloadButton } from './MondayWorkloadButton'
import { useStore } from '../data/store'
import { SIZE_TONE, SIZE_DESCRIPTIONS, functionColor, legacyOwnerName, withFallback } from '../constants'
import { cx, formatDate } from '../lib/format'
import type { FunctionEntry, Task } from '../types'

/** Human-readable span between two ISO dates (inclusive), or null if unavailable. */
function formatDuration(startISO: string | null, endISO: string | null): string | null {
  if (!startISO || !endISO) return null
  const start = new Date(`${startISO}T00:00:00`)
  const end = new Date(`${endISO}T00:00:00`)
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1
  if (!Number.isFinite(days) || days <= 0) return null
  if (days === 1) return '1 day'
  if (days < 14) return `${days} days`
  if (days < 61) return `${Math.round(days / 7)} weeks`
  return `${Math.round(days / 30)} months`
}

/**
 * Read-only task view (a dashboard dot, a calendar day, signed-out users).
 *
 * Kept COMPACT on purpose: the tags sit in one row under the name, the facts in one
 * strip, each function's work types and assets on a single wrapping line, and the
 * people inline — so a typical task reads at a glance without scrolling.
 */
export function TaskDetails({
  task,
  onClose,
  onEdit,
}: {
  task: Task
  onClose?: () => void
  /** When provided, shows an "Edit task details" button (e.g. for signed-in editors). */
  onEdit?: () => void
}) {
  const { settings } = useStore()
  const [lightbox, setLightbox] = useState<string | null>(null)

  const duration = formatDuration(task.startDate, task.endDate)

  // Per-function workload slices. A task with `functionData` shows one card per
  // recording function (in tab order, orphans last); a LEGACY task (no slices)
  // shows a single card for the legacy owner built from its combined fields.
  const fd = task.functionData
  const slices: { name: string; color: string; entry: FunctionEntry }[] = fd
    ? (() => {
        const known = new Set(settings.functions.map((f) => f.name))
        return [
          ...settings.functions
            .filter((f) => fd[f.name])
            .map((f) => ({ name: f.name, color: f.color, entry: fd[f.name]! })),
          ...Object.keys(fd)
            .filter((n) => !known.has(n))
            .map((n) => ({ name: n, color: 'plum', entry: fd[n]! })),
        ]
      })()
    : [
        {
          name: legacyOwnerName(settings.functions),
          color: settings.functions.find((f) => f.name === legacyOwnerName(settings.functions))?.color ?? 'plum',
          entry: {
            types: task.types,
            assetBreakdown: task.assetBreakdown,
            assetTotal: task.assetTotal,
            timelineOn: false,
            startDate: task.startDate,
            endDate: task.endDate,
          },
        },
      ]

  // Ordered, count>0 asset rows for one breakdown (app order first, extras after).
  const assetRowsFor = (breakdown: Record<string, number>) => {
    const order = withFallback(settings.assetTypes)
    const known = order.map((name) => ({ name, count: breakdown[name] ?? 0 })).filter((r) => r.count > 0)
    const extras = Object.keys(breakdown)
      .filter((k) => !order.includes(k) && (breakdown[k] ?? 0) > 0)
      .map((k) => ({ name: k, count: breakdown[k] }))
    return [...known, ...extras]
  }

  return (
    <div className="space-y-3.5">
      {/* Identity: code, name, then every tag in one row */}
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[11px] text-muted">{task.code || 'No code'}</p>
            <h3 className="flex items-center gap-1.5 text-base font-bold leading-snug text-ink">
              {task.starred && <Star className="h-3.5 w-3.5 shrink-0 fill-current text-amber-400" strokeWidth={1.5} aria-label="Starred" />}
              {task.name}
            </h3>
          </div>
          {task.draft && (
            <span
              className="shrink-0 rounded border border-dashed border-faint px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-faint"
              title="Draft — required fields missing; not counted in the dashboard"
            >
              Draft
            </span>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Badge tone={toneForLabel(task.squad)}>{task.squad}</Badge>
          <span
            className={cx(
              'chip',
              task.half === 'H1'
                ? 'bg-navy-50 text-navy-600 dark:bg-white/10 dark:text-navy-100'
                : 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300',
            )}
          >
            {task.half}
          </span>
          <span title={SIZE_DESCRIPTIONS[task.size]}>
            <Badge tone={SIZE_TONE[task.size]}>{task.size}</Badge>
          </span>
          {task.mondayUrl && (
            <a
              href={task.mondayUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open on monday.com (${task.mondayUrl})`}
              className="inline-flex items-center gap-1 rounded border border-line bg-subtle px-2 py-0.5 text-xs font-semibold text-ink transition hover:bg-card hover:border-brand-300"
            >
              <img src="/monday.svg" alt="Monday.com" className="h-3.5 w-3.5" />
              <span>monday.com</span>
            </a>
          )}
        </div>
      </div>

      {/* Facts strip */}
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 rounded-xl bg-subtle px-3.5 py-2.5">
        <Meta label="Campaign">{task.campaign}</Meta>
        <Meta label="Dates">
          {formatDate(task.startDate) || '—'} → {formatDate(task.endDate) || '—'}
          {duration && <span className="font-normal text-muted"> · {duration}</span>}
        </Meta>
        <Meta label="In charge">{task.people.length ? task.people.join(', ') : '—'}</Meta>
      </div>

      {/* Workload by function — one slim card per recording function */}
      <div>
        <div className="mb-1.5 flex items-center gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Workload by function</p>
          <span className="rounded-full border border-line px-2 py-px text-[11px] font-semibold text-ink">
            {task.assetTotal} {task.assetTotal === 1 ? 'asset' : 'assets'}
          </span>
        </div>
        <div className="space-y-1.5">
          {slices.map((s) => {
            const col = functionColor(s.color)
            const rows = assetRowsFor(s.entry.assetBreakdown)
            return (
              <div
                key={s.name}
                className="rounded-lg border border-line border-l-4 bg-card px-3 py-2"
                style={{ borderLeftColor: col.hex }}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h4 className="text-sm font-bold text-ink">{s.name}</h4>
                  <span className="text-xs font-semibold text-muted">
                    {s.entry.assetTotal} {s.entry.assetTotal === 1 ? 'asset' : 'assets'}
                  </span>
                  {s.entry.timelineOn && (s.entry.startDate || s.entry.endDate) && (
                    <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted">
                      <CalendarClock className="h-3 w-3" />
                      {formatDate(s.entry.startDate) || '—'} – {formatDate(s.entry.endDate) || '—'}
                    </span>
                  )}
                </div>
                {/* Work types, then the asset counts, on one wrapping line. */}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {s.entry.types.map((t) => (
                    <Badge key={t} tone="gray">
                      {t}
                    </Badge>
                  ))}
                  {s.entry.types.length > 0 && rows.length > 0 && (
                    <span className="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />
                  )}
                  {rows.map((r) => (
                    <span key={r.name} className="chip border border-line bg-subtle text-ink">
                      {r.name}
                      <span className="font-bold text-rmit-navy dark:text-navy-100">{r.count}</span>
                    </span>
                  ))}
                  {!s.entry.types.length && !rows.length && <span className="text-xs text-muted">Nothing recorded.</span>}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Note */}
      {task.note ? (
        <div className="whitespace-pre-wrap rounded-xl bg-subtle px-3.5 py-2.5 text-sm text-ink">
          <p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Note</p>
          {task.note}
        </div>
      ) : null}

      {/* Demo images */}
      {task.images?.length ? (
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Demo images ({task.images.length})
          </p>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {task.images.map((img) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setLightbox(img.url)}
                title="View larger"
                className="group relative aspect-square overflow-hidden rounded-lg border border-line bg-subtle"
              >
                <img
                  src={img.url}
                  alt=""
                  loading="lazy"
                  className="h-full w-full cursor-zoom-in object-cover transition group-hover:scale-105"
                />
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {task.mondayUrl && <MondayWorkloadButton key={task.id} task={task} />}

      {(onClose || onEdit) && (
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          {onEdit && (
            <button className="btn-primary" onClick={onEdit}>
              Edit task details
            </button>
          )}
          {onClose && (
            <button className="btn-outline" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      )}
      {lightbox && <ImageLightbox src={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  )
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="text-sm font-medium text-ink">{children}</p>
    </div>
  )
}
