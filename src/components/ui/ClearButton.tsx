import { X } from 'lucide-react'
import { cx } from '../../lib/format'

/**
 * A small × inside a text field (absolutely placed — give the field's wrapper `relative`
 * and the input some right padding). Clears the field and keeps the cursor in it.
 */
export function ClearButton({ onClear, label = 'Clear', className }: { onClear: () => void; label?: string; className?: string }) {
  return (
    <button
      type="button"
      // mousedown, not click: keep focus in the field (and skip its blur handling)
      onMouseDown={(e) => {
        e.preventDefault()
        onClear()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onClear()
        }
      }}
      title={label}
      aria-label={label}
      className={cx('absolute top-1/2 -translate-y-1/2 rounded-md p-1 text-faint transition hover:bg-subtle hover:text-ink', className ?? 'right-1.5')}
    >
      <X className="h-3.5 w-3.5" />
    </button>
  )
}
