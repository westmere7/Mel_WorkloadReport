import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

/**
 * Currently-open modals, oldest first. Escape closes only the TOP one — without
 * this, a modal opened from inside another (e.g. the rate history over the rates
 * editor) would take its parent down with it on a single keypress.
 */
const openModals: object[] = []

/** True while any modal is open — the full-screen card view leaves Escape to the modal. */
export const isModalOpen = () => openModals.length > 0

interface ModalProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  /** Explicit max-width utility classes — overrides the wide/default sizing. */
  widthClass?: string
  /** Close when clicking the backdrop. Default true; set false to require explicit dismiss. */
  closeOnBackdrop?: boolean
}

export function Modal({ open, onClose, title, children, footer, wide, widthClass, closeOnBackdrop = true }: ModalProps) {
  // Through a ref so the effect depends on `open` alone: re-running it on a new
  // onClose identity would re-push this modal and steal "topmost" from a child.
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const token = {}
    openModals.push(token)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (openModals[openModals.length - 1] !== token) return
      // Mark the key as handled: React closes this modal straight away, so a later
      // listener (the full-screen card view) can't tell a modal was open — it checks
      // defaultPrevented instead and leaves this Escape alone.
      e.preventDefault()
      onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      const i = openModals.indexOf(token)
      if (i !== -1) openModals.splice(i, 1)
    }
  }, [open])

  if (!open) return null

  // ⚠️ Portalled to <body> rather than rendered where it sits in the tree. A modal
  // opened from inside a card (PanelInfo's "?") would otherwise be a DOM descendant
  // of that card — and `position: fixed` resolves against the nearest TRANSFORMED
  // ancestor, not the viewport, so the dialog would be trapped inside the card
  // whenever the card is scaled: on hover (see .card:hover in index.css), and when
  // presented full screen. React events still bubble through the React tree, so
  // nothing about the callers changes.
  return createPortal(
    <div
      // z-[70]: above a card shown full screen (CardPresenter, z 60–62), so a pop-up
      // opened from it (the tasks behind a figure, a task's details) sits on top.
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-navy-900/70 p-4 backdrop-blur-sm sm:p-8"
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        // One width whatever's inside (a task's Details and Assets tabs keep the same size).
        // Wide pop-ups sit near the top on desktop (not centred), so switching a task's tabs
        // doesn't move the header and tabs — only the bottom edge follows the content.
        className={`card my-auto w-full ${widthClass ?? (wide ? 'max-w-3xl lg:mb-auto lg:mt-[6vh] lg:max-w-[88rem]' : 'max-w-lg')} p-0`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* min-w-0 on the heading (and shrink-0 on the close button) so a long
            title can clip or scroll inside the header instead of pushing past it. */}
        <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
          <h2 className="min-w-0 text-base font-bold text-ink">{title}</h2>
          <button onClick={onClose} className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="px-5 py-5 lg:px-7 lg:py-6">{children}</div>
        {footer && (
          <div className="flex justify-end gap-2 border-t border-line px-5 py-4">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  )
}
