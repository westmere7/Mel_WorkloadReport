import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, Download, ExternalLink, FolderOpen, Pencil, X } from 'lucide-react'
import { HubLockup, previewBrandVariant } from '../hub/HubBrand'
import { HubTaskModal } from '../hub/HubTaskModal'
import { Modal, isModalOpen } from '../ui/Modal'
import { PublicationForm } from './PublicationSettings'
import { useStore } from '../../data/store'
import { useAuth } from '../../lib/auth'
import { DEFAULT_PUBLICATION_VIEW } from '../../constants'
import { cx, formatDate } from '../../lib/format'
import { labelFromUrl, linkHost } from '../../lib/links'
import { trackDownload } from '../../lib/insights'
import { pubDownloadUrl, pubSize, pubUrl, type Publication } from '../../lib/publications'

/** Phones and tablets: an embedded PDF is unreliable there — show the cover and open the PDF instead. */
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(hover: none), (pointer: coarse)').matches

/**
 * PublicationShelf's READER — one publication, as large as the screen allows, with its details
 * beside it (like VideoView's full view): the PDF (the browser's own viewer, loading page by
 * page), the language versions, the facts, the task it's on, the FA folder, and Download.
 */
export function PublicationReader({ pub, initialVariant = 0, onClose }: { pub: Publication; initialVariant?: number; onClose: () => void }) {
  const [brand] = useState(previewBrandVariant)
  const [i, setI] = useState(initialVariant)
  // The task pop-up: its details (the Task fact) or its Assets (Edit details on a task's publication).
  const [taskOpen, setTaskOpen] = useState<false | 'details' | 'assets'>(false)
  const [editingOwn, setEditingOwn] = useState(false)
  const { canEdit } = useAuth()
  const { settings, saveSettings } = useStore()
  // Signed in: edit it where it lives — a task's publication on the task (its Assets), one added
  // in PublicationShelf in its form (like VideoView's edit).
  const own = pub.task ? undefined : (settings.publications ?? []).find((o) => `pv:${o.id}` === pub.key)
  const canEditThis = canEdit && (!!pub.task || !!own)
  const v = pub.variants[i] ?? pub.variants[0]

  // Esc closes (a pop-up over it — the task's details — takes Esc first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement && !isModalOpen() && !e.defaultPrevented) {
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  // The page behind doesn't scroll while reading.
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  if (!v) return null
  const download = pubDownloadUrl(v, `${pub.title} ${v.language}.pdf`)
  const otherLangs = pub.info.otherLanguages ?? []

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-0 backdrop-blur-md sm:p-5" onClick={onClose}>
      <div
        role="dialog"
        aria-label={pub.title}
        onClick={(e) => e.stopPropagation()}
        className="relative flex h-full w-full flex-col overflow-hidden bg-card text-ink shadow-2xl sm:rounded-2xl lg:h-[calc(100vh-2.5rem)] lg:max-w-[100rem] lg:flex-row"
      >
        {/* ── The PDF ── */}
        <div className="relative min-h-0 flex-none bg-[#1b1b1f] lg:flex-1">
          {TOUCH ? (
            <div className="flex flex-col items-center gap-4 px-6 py-6">
              <img src={pubUrl(v.cover)} alt="" className="h-[42vh] w-auto rounded-lg shadow-xl ring-1 ring-white/10" />
              <a
                href={pubUrl(v.file)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-[#0b0b22] transition hover:bg-white/85"
              >
                <ExternalLink className="h-4 w-4" /> Open the PDF
              </a>
            </div>
          ) : (
            <iframe key={v.file} src={`${pubUrl(v.file)}#view=FitH`} title={`${pub.title} (${v.language})`} className="h-[60vh] w-full border-0 lg:absolute lg:inset-0 lg:h-full" />
          )}
        </div>

        {/* ── Details ── */}
        <aside className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-6 pb-6 lg:w-[420px] lg:flex-none lg:px-10 lg:pb-8">
          {/* Header: lockup + close (sticky, so close never scrolls away on a phone). */}
          <div className="sticky top-0 z-10 -mx-6 flex items-center gap-3 bg-card px-6 pb-1 pt-5 lg:-mx-10 lg:px-10 lg:pt-8">
            <HubLockup variant={brand} name="PublicationShelf" className="h-9 min-w-0" />
            <button type="button" onClick={onClose} aria-label="Close" className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-subtle text-muted transition hover:text-ink">
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* 1 · What it is. */}
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              {pub.info.year != null && <span className="rounded-full bg-subtle px-2.5 py-1 text-xs font-semibold text-muted">{pub.info.year}</span>}
              {pub.info.audience && <span className="rounded-full bg-subtle px-2.5 py-1 text-xs font-semibold text-muted">{pub.info.audience}</span>}
            </div>
            <h2 className="mt-4 font-display text-[1.75rem] font-bold leading-[1.15]">{pub.title}</h2>
            {pub.info.description && <p className="mt-3 text-[13px] leading-relaxed text-muted">{pub.info.description}</p>}
          </div>

          {/* 2 · Languages (versions here) — pick one to read. */}
          {pub.variants.length > 1 && (
            <div>
              <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-faint">Languages</h3>
              <div role="radiogroup" aria-label="Language" className="mt-2.5 flex flex-wrap gap-1.5">
                {pub.variants.map((x, k) => (
                  <button
                    key={x.id}
                    type="button"
                    role="radio"
                    aria-checked={k === i}
                    onClick={() => setI(k)}
                    className={cx('inline-flex h-8 items-center rounded-full px-3 text-xs font-semibold transition', k === i ? 'bg-ink text-card' : 'bg-subtle text-muted hover:text-ink')}
                  >
                    {x.language}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 3 · The facts. */}
          <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 border-y border-line py-5 text-sm">
            <Fact label="Language">{v.language}</Fact>
            <Fact label="Pages">{v.pages}</Fact>
            <Fact label="Size">{pubSize(v.bytes)}</Fact>
            {otherLangs.length > 0 && <Fact label="Also in the FA folder">{otherLangs.join(', ')}</Fact>}
            {v.addedAt && <Fact label="Added">{formatDate(v.addedAt)}</Fact>}
            {/* The task it belongs to — its details open over the reader. */}
            {pub.task && (
              <Fact label="Task">
                <button type="button" onClick={() => setTaskOpen('details')} title="View the task's details" className="text-left underline decoration-line underline-offset-4 transition hover:decoration-ink">
                  {pub.task.name}
                </button>
              </Fact>
            )}
          </dl>

          {/* 4 · Where the final files are. */}
          <section>
            <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-faint">Final artwork</h3>
            {pub.faUrl ? (
              <div className="mt-3 flex items-center rounded-xl bg-subtle ring-1 ring-line transition focus-within:ring-ink/30 hover:ring-ink/30">
                <a href={pub.faUrl} target="_blank" rel="noopener noreferrer" title={pub.faUrl} className="group flex min-w-0 flex-1 items-center gap-3 py-3.5 pl-4 pr-2 outline-none">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-card text-ink">
                    <FolderOpen className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{labelFromUrl(pub.faUrl)}</span>
                    <span className="block text-xs text-muted">Open in {linkHost(pub.faUrl)}</span>
                  </span>
                  <ExternalLink className="h-4 w-4 shrink-0 text-muted transition group-hover:text-ink" />
                </a>
                <CopyButton text={pub.faUrl} />
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted">No FA link yet — ask the GCMC team for the final files.</p>
            )}
          </section>

          {/* 5 · Get it. */}
          <div className="mt-auto flex flex-wrap gap-2">
            <a href={download} onClick={() => trackDownload(pub.key, pub.title)} className="inline-flex h-10 items-center gap-2 rounded-full bg-rmit-red px-5 text-sm font-bold text-white shadow-md shadow-rmit-red/25 transition hover:bg-rmit-red/90">
              <Download className="h-4 w-4" /> Download PDF
            </a>
            {canEditThis ? (
              <button
                type="button"
                onClick={() => (pub.task ? setTaskOpen('assets') : setEditingOwn(true))}
                title={pub.task ? 'Edit it on its task (Assets)' : 'Edit this publication'}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-subtle px-5 text-sm font-semibold text-ink transition hover:bg-line"
              >
                <Pencil className="h-4 w-4" /> Edit details
              </button>
            ) : (
              <a href={pubUrl(v.file)} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full bg-subtle px-5 text-sm font-semibold text-ink transition hover:bg-line">
                <ExternalLink className="h-4 w-4" /> Open in new tab
              </a>
            )}
          </div>
        </aside>
        {pub.task && <HubTaskModal taskId={taskOpen ? pub.task.id : null} startOn={taskOpen === 'assets' ? 'assets' : undefined} onClose={() => setTaskOpen(false)} />}
        {own && (
          <Modal open={editingOwn} onClose={() => setEditingOwn(false)} title="Edit publication" widthClass="max-w-2xl" closeOnBackdrop={false}>
            {editingOwn && (
              <PublicationForm
                initial={own}
                categories={(settings.publicationView ?? DEFAULT_PUBLICATION_VIEW).categories}
                onCancel={() => setEditingOwn(false)}
                onSave={async (next) => {
                  await saveSettings({ ...settings, publications: (settings.publications ?? []).map((o) => (o.id === next.id ? next : o)) })
                  setEditingOwn(false)
                }}
              />
            )}
          </Modal>
        )}
      </div>
    </div>,
    document.body,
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

/** Copies `text`; a checkmark confirms it for a moment. */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => setCopied(false), 1600)
    return () => window.clearTimeout(t)
  }, [copied])
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
        } catch {
          /* clipboard blocked — the link is still there to open */
        }
      }}
      title={copied ? 'Copied' : 'Copy the link'}
      aria-label="Copy the FA link"
      className="mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-card hover:text-ink"
    >
      {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
    </button>
  )
}
