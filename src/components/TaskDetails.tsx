import { useState } from 'react'
import { CalendarClock, ChevronDown, ChevronsUpDown, ExternalLink, Paperclip, Play, Star } from 'lucide-react'
import { LineSummary } from './TaskAssetsEditors'
import { linkHost, videoThumb, withLooseImages } from '../lib/links'
import { pubUrl } from '../lib/publications'
import { ImageLightbox } from './ui/ImageLightbox'
import { MondayWorkloadButton } from './MondayWorkloadButton'
import { useStore } from '../data/store'
import { SIZE_DESCRIPTIONS, functionColor, legacyOwnerName, withFallback } from '../constants'
import { cx, formatDate } from '../lib/format'
import type { FunctionEntry, Task, TaskImage } from '../types'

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
  onEditAssets,
}: {
  task: Task
  onClose?: () => void
  /** When provided, shows an "Edit task details" button (e.g. for signed-in editors). */
  onEdit?: () => void
  /** When provided, shows an "Edit assets" button — the task form opened on its Assets panel. */
  onEditAssets?: () => void
}) {
  const { settings } = useStore()
  const [lightbox, setLightbox] = useState<string | null>(null)

  const duration = formatDuration(task.startDate, task.endDate)
  // Asset lines as shown — images a task had before lines existed appear as one "Demo images" line.
  const assetLines = withLooseImages(task.links?.lines ?? [], task.images ?? [])
  const imgById = new Map((task.images ?? []).map((i) => [i.id, i]))
  const [folded, setFolded] = useState<Set<string>>(() => new Set())
  const toggleFold = (id: string) =>
    setFolded((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const allFolded = assetLines.length > 0 && assetLines.every((l) => folded.has(l.id))

  // Per-function workload slices. A task with `functionData` shows one card per
  // recording function (in tab order, orphans last); a LEGACY task (no slices)
  // shows a single card for the legacy owner built from its combined fields.
  const fd = task.functionData
  const slices: { name: string; color: string; entry: FunctionEntry }[] = fd
    ? (() => {
        const known = new Set(settings.functions.map((f) => f.name))
        return [
          ...settings.functions.filter((f) => fd[f.name]).map((f) => ({ name: f.name, color: f.color, entry: fd[f.name]! })),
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

  const total = slices.reduce((n, s) => n + s.entry.assetTotal, 0)
  // Two tabs: the overview, and the deliverables (asset lines) — which can run long.
  const [tab, setTab] = useState<'overview' | 'deliverables'>('overview')

  return (
    <div className="space-y-6">
      {/* 1 · Identity — a quiet eyebrow (code · squad · half · size), then the name. */}
      <header>
        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
          {task.code && (
            <>
              <span className="font-mono normal-case tracking-normal">{task.code}</span>
              <Dot />
            </>
          )}
          <span>{task.squad}</span>
          <Dot />
          <span>{task.half}</span>
          <Dot />
          <span title={SIZE_DESCRIPTIONS[task.size]}>Size {task.size}</span>
          {task.draft && (
            <span className="ml-1 rounded border border-dashed border-faint px-1.5 py-px text-[10px] font-bold text-faint" title="Draft — required fields missing; not counted in the dashboard">
              Draft
            </span>
          )}
          {task.mondayUrl && (
            <a
              href={task.mondayUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open on monday.com (${task.mondayUrl})`}
              className="ml-auto inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 normal-case tracking-normal text-muted transition hover:bg-subtle hover:text-ink"
            >
              <img src="/monday.svg" alt="" className="h-3.5 w-3.5" />
              monday.com
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
        <h3 className="mt-1.5 flex items-start gap-2 text-xl font-bold leading-tight text-ink">
          {task.starred && <Star className="mt-1 h-4 w-4 shrink-0 fill-current text-amber-400" strokeWidth={1.5} aria-label="Starred" />}
          {task.name}
        </h3>
      </header>

      {assetLines.length > 0 && (
        <div role="tablist" aria-label="Task" className="inline-flex items-center gap-0.5 rounded-xl bg-subtle p-1">
          {(
            [
              ['overview', 'Overview'],
              ['deliverables', 'Assets'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cx(
                'inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-sm font-semibold transition',
                tab === key ? 'bg-card text-ink shadow-sm ring-1 ring-line' : 'text-muted hover:text-ink',
              )}
            >
              {key === 'deliverables' && <Paperclip className="h-3.5 w-3.5" />}
              {label}
              {key === 'deliverables' && <span className="rounded-full bg-emerald-500/15 px-1.5 text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{assetLines.length}</span>}
            </button>
          ))}
        </div>
      )}

      {tab === 'overview' || !assetLines.length ? (
        <>
          {/* 2 · Key facts — three plain columns. */}
          <dl className="grid gap-x-8 gap-y-3 border-y border-line py-3.5 sm:grid-cols-[auto_auto_minmax(0,1fr)]">
            <Meta label="Dates">
              {formatDate(task.startDate) || '—'} → {formatDate(task.endDate) || '—'}
              {duration && <span className="text-muted"> · {duration}</span>}
            </Meta>
            <Meta label="Campaign">{task.campaign || '—'}</Meta>
            <Meta label="In charge">{task.people.length ? task.people.join(', ') : '—'}</Meta>
          </dl>

          {/* 3 · Workload — the total, how it splits by function, then each function. */}
          <section>
            <div className="flex items-end justify-between gap-3">
              <SectionTitle>Workload</SectionTitle>
              <p className="text-sm text-muted">
                <span className="text-2xl font-bold tabular-nums leading-none text-ink">{task.assetTotal}</span> {task.assetTotal === 1 ? 'asset' : 'assets'}
              </p>
            </div>
            {total > 0 && slices.length > 1 && (
              <div className="mt-2.5 flex h-1.5 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
                {slices.map((s) =>
                  s.entry.assetTotal > 0 ? <span key={s.name} style={{ width: `${(s.entry.assetTotal / total) * 100}%`, background: functionColor(s.color).hex }} className="h-full" /> : null,
                )}
              </div>
            )}
            <div className="mt-3 divide-y divide-line rounded-xl border border-line">
              {slices.map((s) => {
                const col = functionColor(s.color)
                const rows = assetRowsFor(s.entry.assetBreakdown)
                return (
                  <div key={s.name} className="px-4 py-3">
                    <div className="flex items-baseline gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 translate-y-[-1px] self-center rounded-full" style={{ background: col.hex }} aria-hidden="true" />
                      <h4 className="text-sm font-bold text-ink">{s.name}</h4>
                      {s.entry.timelineOn && (s.entry.startDate || s.entry.endDate) && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                          <CalendarClock className="h-3 w-3" />
                          {formatDate(s.entry.startDate) || '—'} – {formatDate(s.entry.endDate) || '—'}
                        </span>
                      )}
                      <span className="ml-auto text-sm tabular-nums text-muted">
                        <span className="font-bold text-ink">{s.entry.assetTotal}</span> {s.entry.assetTotal === 1 ? 'asset' : 'assets'}
                      </span>
                    </div>
                    {s.entry.types.length > 0 && <p className="mt-0.5 pl-[18px] text-xs text-muted">{s.entry.types.join(' · ')}</p>}
                    {rows.length > 0 && (
                      <ul className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(10.5rem,13.5rem))] gap-x-8 gap-y-1 pl-[18px]">
                        {rows.map((r) => (
                          <li key={r.name} className="flex min-w-0 items-baseline justify-between gap-2 border-b border-dotted border-line pb-1 text-[13px]">
                            <span className="truncate text-ink/85">{r.name}</span>
                            <span className="font-semibold tabular-nums text-ink">{r.count}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {!s.entry.types.length && !rows.length && <p className="mt-0.5 pl-[18px] text-xs text-faint">Nothing recorded.</p>}
                  </div>
                )
              })}
            </div>
          </section>

          {/* Note */}
          {task.note ? (
            <section>
              <SectionTitle>Note</SectionTitle>
              <p className="mt-2 whitespace-pre-wrap rounded-xl bg-subtle px-4 py-3 text-sm leading-relaxed text-ink">{task.note}</p>
            </section>
          ) : null}

          {task.mondayUrl && <MondayWorkloadButton key={task.id} task={task} />}
        </>
      ) : (
        <>
          {/* Assets — one row per deliverable: its name, the FA (final artwork) link, and
          the demo beside it, so whoever watches the demo can always reach the source. */}
          {assetLines.length ? (
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span />
                {assetLines.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setFolded(allFolded ? new Set() : new Set(assetLines.map((l) => l.id)))}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted transition hover:text-ink"
                  >
                    <ChevronsUpDown className="h-3.5 w-3.5" />
                    {allFolded ? 'Expand all' : 'Collapse all'}
                  </button>
                )}
              </div>
              <div className="divide-y divide-line rounded-xl border border-line">
                {assetLines.map((l) =>
                  folded.has(l.id) ? (
                    // Collapsed: name, FA link, first demos and what the demo holds — all still clickable.
                    <div key={l.id} className="flex items-center gap-1 py-1 pl-3 pr-1.5">
                      <LineSummary line={l} images={l.imageIds.map((id) => imgById.get(id)).filter((x): x is TaskImage => !!x)} onToggle={() => toggleFold(l.id)} onOpenImage={setLightbox} />
                      <FoldButton open={false} onClick={() => toggleFold(l.id)} />
                    </div>
                  ) : (
                    <div key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 pl-3 pr-1.5">
                      <button type="button" onClick={() => toggleFold(l.id)} title="Collapse" className="min-w-0 flex-1 truncate text-left text-sm font-semibold text-ink">
                        {l.name || 'Untitled asset'}
                      </button>
                      {l.faUrl ? (
                        <a
                          href={l.faUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`Final artwork — ${l.faUrl}`}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-subtle px-2 py-0.5 text-xs font-semibold text-ink transition hover:border-brand-300 hover:bg-card"
                        >
                          <span className="text-[10px] font-bold text-muted">FA</span>
                          {linkHost(l.faUrl)}
                          <ExternalLink className="h-3 w-3 text-muted" />
                        </a>
                      ) : (
                        <span className="shrink-0 text-[11px] text-faint">No FA link</span>
                      )}
                      <FoldButton open onClick={() => toggleFold(l.id)} />
                      {(l.imageIds.length > 0 || l.videos.length > 0 || (l.publications?.length ?? 0) > 0) && (
                        <div className="flex w-full flex-wrap gap-1.5">
                          {/* PDFs (PublicationShelf): their covers, each opening the PDF. */}
                          {(l.publications ?? []).map((p) => (
                            <a
                              key={p.id}
                              href={pubUrl(p.file)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`${p.language} PDF · ${p.pages} pages`}
                              className="group relative h-14 w-10 overflow-hidden rounded-md border border-line bg-subtle"
                            >
                              <img src={pubUrl(p.cover)} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />
                            </a>
                          ))}
                          {l.imageIds.map((id) => {
                            const img = imgById.get(id)
                            return img ? (
                              <button
                                key={id}
                                type="button"
                                onClick={() => setLightbox(img.url)}
                                title="View larger"
                                className="group relative h-14 w-14 overflow-hidden rounded-md border border-line bg-subtle"
                              >
                                <img src={img.url} alt="" loading="lazy" className="h-full w-full cursor-zoom-in object-cover transition group-hover:scale-105" />
                              </button>
                            ) : null
                          })}
                          {l.videos.map((v) => {
                            const thumb = videoThumb(v)
                            return (
                              <a
                                key={v.id}
                                href={v.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={v.title ?? `Watch on ${v.provider === 'youtube' ? 'YouTube' : 'Vimeo'}`}
                                className="group relative h-14 w-[100px] overflow-hidden rounded-md border border-line bg-black/80"
                              >
                                {thumb && <img src={thumb} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />}
                                <span className="absolute inset-0 flex items-center justify-center">
                                  <span className="rounded-full bg-black/60 p-1 text-white">
                                    <Play className="h-3 w-3 fill-current" />
                                  </span>
                                </span>
                              </a>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  ),
                )}
              </div>
            </div>
          ) : null}
        </>
      )}

      {(onClose || onEdit || onEditAssets) && (
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          {onEditAssets && (
            <button className="btn-outline mr-auto" onClick={onEditAssets}>
              Edit assets
            </button>
          )}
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

function FoldButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open} title={open ? 'Collapse' : 'Expand'} className="shrink-0 rounded-md p-1 text-muted transition hover:bg-subtle hover:text-ink">
      <ChevronDown className={cx('h-4 w-4 transition-transform', !open && '-rotate-90')} />
    </button>
  )
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-ink">{children}</dd>
    </div>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">{children}</h4>
}

function Dot() {
  return <span className="h-[3px] w-[3px] rounded-full bg-faint" aria-hidden="true" />
}
