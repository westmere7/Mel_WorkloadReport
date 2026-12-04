import { cx } from '../lib/format'

/**
 * The same small footer on the dashboard and on VideoView — just quiet small text.
 * `compact`: the slimmer one pinned under the dashboard's content.
 */
export function SiteFooter({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <footer
      className={cx(
        'flex flex-col items-center gap-1 px-5 text-center text-[11px] text-faint sm:flex-row sm:justify-between sm:text-left',
        compact ? 'py-2' : 'py-3.5',
        className,
      )}
    >
      <span>Global Content Marketing &amp; Creative (GCMC)</span>
      <span>Copyright © 2026 RMIT University</span>
    </footer>
  )
}
