import { useState, useRef } from 'react'
import { ClearButton } from './ui/ClearButton'
import { ExternalLink, Link2, Replace } from 'lucide-react'
import { checkAssetUrl, linkHost } from '../lib/links'
import { describeSharing, faSuggestions, sharingOf, useFaUses } from '../lib/faLinks'
import { cx } from '../lib/format'
import type { AssetLine } from '../types'

/**
 * The FA (final artwork) link field. Besides checking the link as it's typed, it offers
 * links ALREADY in use — this task's other lines first, then other tasks — so several
 * assets cut from one folder point at exactly the same link. Below it, it says where
 * the link is shared, and (in the full form) offers to re-point it everywhere.
 */
export function FaLinkInput({
  value,
  onChange,
  taskId,
  localLines,
  lineId,
  onReplaceEverywhere,
  inputClassName,
  prefix = true,
  placeholder = 'Final artwork link (optional) — https://…sharepoint.com/…',
}: {
  value: string
  onChange: (next: string) => void
  /** The task being edited (its saved lines are superseded by `localLines`). */
  taskId?: string
  /** The task's lines as they stand in the form. */
  localLines: AssetLine[]
  /** The line this field belongs to (excluded from "shared with"). */
  lineId?: string
  /** Offered when the link is shared — opens the replace-everywhere dialog. */
  onReplaceEverywhere?: () => void
  inputClassName?: string
  /** Show the small "FA" tag inside the field. */
  prefix?: boolean
  placeholder?: string
}) {
  const uses = useFaUses()
  const inputRef = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [active, setActive] = useState(0)

  const check = value.trim() ? checkAssetUrl(value) : null
  const suggestions = focused && !dismissed ? faSuggestions(uses, { taskId, localLines, lineId, query: value }) : []
  const sharing = check?.ok ? sharingOf(uses, check.url, { taskId, localLines, lineId }) : null
  const sharedCount = sharing ? sharing.here.length + sharing.elsewhere.length : 0

  const pick = (url: string) => {
    onChange(url)
    setDismissed(true)
  }

  return (
    <div className="min-w-0">
      <div className="relative">
        {prefix && (
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 rounded bg-subtle px-1.5 py-px text-[10px] font-bold text-muted">FA</span>
        )}
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => {
            onChange(e.target.value)
            setDismissed(false)
            setActive(0)
          }}
          onFocus={() => {
            setFocused(true)
            setDismissed(false)
          }}
          onBlur={() => {
            setFocused(false)
            // Store the normalised form once it's valid ("rmit.sharepoint.com/…" → https://…).
            if (check?.ok && check.url !== value) onChange(check.url)
          }}
          onKeyDown={(e) => {
            if (!suggestions.length) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % suggestions.length : (i - 1 + suggestions.length) % suggestions.length))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              pick(suggestions[Math.min(active, suggestions.length - 1)].url)
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              setDismissed(true)
            }
          }}
          placeholder={placeholder}
          aria-label="FA link"
          aria-autocomplete="list"
          autoComplete="off"
          className={cx('input w-full', prefix && 'pl-10', value && (check?.ok ? 'pr-16' : 'pr-9'), check && !check.ok && 'border-rmit-red', inputClassName)}
        />
        {check?.ok && (
          <a
            href={check.url}
            target="_blank"
            rel="noopener noreferrer"
            title={`Open ${check.url}`}
            className="absolute right-8 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted transition hover:bg-subtle hover:text-ink"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}

        {value && (
          <ClearButton
            label="Clear FA link"
            onClear={() => {
              onChange('')
              inputRef.current?.focus()
            }}
          />
        )}

        {/* Links already in use — pick one so shared assets point at the same folder. */}
        {suggestions.length > 0 && (
          <div role="listbox" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-line bg-card py-1 shadow-xl">
            <p className="px-3 pb-1 pt-1 text-[10px] font-bold uppercase tracking-wide text-faint">FA links already in use</p>
            {suggestions.map((s, i) => (
              <button
                key={s.key}
                type="button"
                role="option"
                aria-selected={i === active}
                // mousedown, not click: the field's blur would otherwise close the list first.
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(s.url)
                }}
                onMouseEnter={() => setActive(i)}
                className={cx('flex w-full items-start gap-2.5 px-3 py-1.5 text-left', i === active && 'bg-subtle')}
              >
                <span className="mt-0.5 shrink-0 rounded bg-subtle px-1.5 py-px text-[10px] font-bold uppercase text-muted">{linkHost(s.url)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{s.label}</span>
                  <span className="block truncate text-[11px] text-muted">Used by {describeSharing(s)}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {check && (
        <p className={cx('mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] font-medium', check.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rmit-red')}>
          {check.ok ? `✓ ${linkHost(check.url)} link` : check.reason}
          {sharing && sharedCount > 0 && (
            <>
              <span className="text-faint">·</span>
              <span className="inline-flex min-w-0 items-center gap-1 text-muted" title={describeSharing(sharing, 20)}>
                <Link2 className="h-3 w-3 shrink-0" />
                <span className="truncate">Shared with {describeSharing(sharing)}</span>
              </span>
              {onReplaceEverywhere && (
                <button type="button" onClick={onReplaceEverywhere} className="inline-flex items-center gap-1 font-semibold text-muted underline-offset-2 hover:text-ink hover:underline">
                  <Replace className="h-3 w-3" /> Replace everywhere…
                </button>
              )}
            </>
          )}
        </p>
      )}
    </div>
  )
}
