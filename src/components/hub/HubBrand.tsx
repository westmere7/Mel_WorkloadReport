import { useEffect } from 'react'
import { cx } from '../../lib/format'

// ─────────────────────────────────────────────────────────────────────────────
// The Videos Hub lockup: RMIT logo │ hub name. A few type treatments are kept here
// while one is picked — `?brand=a…e` on /videos previews each (TEMPORARY: once one is
// chosen, the rest and the preview switch go, and its font is bundled like Inter).
// ─────────────────────────────────────────────────────────────────────────────

export type BrandVariant = 'current' | 'a' | 'b' | 'c' | 'd' | 'e'
export const BRAND_VARIANTS: BrandVariant[] = ['current', 'a', 'b', 'c', 'd', 'e']

const PREVIEW_FONTS =
  'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Manrope:wght@500;600;800&family=Sora:wght@400;600;700&family=Space+Grotesk:wght@500;700&family=Unbounded:wght@500;700&display=swap'

export function previewBrandVariant(): BrandVariant {
  const v = new URLSearchParams(window.location.search).get('brand') as BrandVariant | null
  return v && BRAND_VARIANTS.includes(v) ? v : 'current'
}

/** The words beside the logo, in the chosen treatment. */
export function HubWordmark({ variant, size = 'md', name = 'VideoView' }: { variant: BrandVariant; size?: 'md' | 'lg'; /** The hub's name under GCMC (VideoView, PublicationShelf). */ name?: string }) {
  useEffect(() => {
    if (variant === 'current' || document.getElementById('hub-brand-fonts')) return
    const l = document.createElement('link')
    l.id = 'hub-brand-fonts'
    l.rel = 'stylesheet'
    l.href = PREVIEW_FONTS
    document.head.appendChild(l)
  }, [variant])

  switch (variant) {
    // A — Space Grotesk: techy, quietly confident. Small tracked label over a bold name.
    case 'a':
      return (
        <span className="min-w-0 leading-none" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
          <span className="block text-[10px] font-medium uppercase tracking-[0.28em] text-muted">GCMC</span>
          <span className="mt-1 block text-[19px] font-bold tracking-tight">
            Video<span className="text-rmit-red">View</span>
          </span>
        </span>
      )
    // B — Sora: geometric and friendly, one line. Weight contrast does the work.
    case 'b':
      return (
        <span className="min-w-0 whitespace-nowrap leading-none" style={{ fontFamily: "'Sora', sans-serif" }}>
          <span className="text-[17px] font-bold tracking-tight">GCMC</span>{' '}
          <span className="text-[17px] font-normal text-muted">VideoView</span>
          <span className="ml-1 inline-block h-1.5 w-1.5 -translate-y-0.5 rounded-full bg-rmit-red align-middle" />
        </span>
      )
    // C — Manrope: product-UI clean. Name first, team as a red caption.
    case 'c':
      return (
        <span className="min-w-0 leading-none" style={{ fontFamily: "'Manrope', sans-serif" }}>
          <span className="block text-[18px] font-extrabold tracking-[-0.02em]">VideoView</span>
          <span className="mt-1 block text-[11px] font-semibold uppercase tracking-[0.18em] text-rmit-red">by GCMC</span>
        </span>
      )
    // D — Unbounded: wide display face, a bolder "media brand" feel.
    case 'd':
      return (
        <span className="min-w-0 leading-none" style={{ fontFamily: "'Unbounded', sans-serif" }}>
          <span className="block text-[15px] font-bold uppercase tracking-tight">GCMC</span>
          <span className="mt-1 block text-[11px] font-medium uppercase tracking-[0.12em] text-rmit-red">VideoView</span>
        </span>
      )
    // E — Instrument Serif + Manrope: editorial / cinematic. Italic serif name, sans label.
    case 'e':
      return (
        <span className="min-w-0 leading-none">
          <span className="block text-[10px] font-semibold uppercase tracking-[0.26em] text-muted" style={{ fontFamily: "'Manrope', sans-serif" }}>
            GCMC
          </span>
          <span className="block text-[25px] italic leading-[1.05] tracking-tight" style={{ fontFamily: "'Instrument Serif', serif" }}>
            Video<span className="text-rmit-red">View</span>
          </span>
        </span>
      )
    default:
      return (
        <span className="min-w-0 leading-tight">
          <span className={cx('block font-black tracking-tight', size === 'lg' ? 'text-[18px]' : 'text-[15px]')}>GCMC</span>
          <span className={cx('block font-bold text-rmit-red', size === 'lg' ? 'text-[15px]' : 'text-[13px]')}>{name}</span>
        </span>
      )
  }
}

/** The thin rule between the RMIT logo and the hub's name. */
export function BrandDivider({ className }: { className?: string }) {
  return <span aria-hidden className={cx('h-8 w-px shrink-0 bg-line', className)} />
}

/** RMIT logo │ hub name — the hub's lockup (sidebar, the full video view). */
export function HubLockup({ variant, className, name }: { variant: BrandVariant; className?: string; name?: string }) {
  return (
    <span className={cx('flex items-center gap-3', className)}>
      <img src="/RMIT_full.svg" alt="RMIT" className="h-8 w-auto shrink-0 dark:hidden" />
      <img src="/RMIT_red.svg" alt="RMIT" className="hidden h-8 w-auto shrink-0 dark:block" />
      <BrandDivider />
      <HubWordmark variant={variant} name={name} />
    </span>
  )
}
