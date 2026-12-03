import { useEffect } from 'react'
import { ensureMaterialIcons, safeIcon } from '../../lib/materialIcons'

/** A Material Symbols (Rounded) icon, sized like a lucide icon (`size` px, default 16).
 *  Unknown names fall back to "movie" so the ligature text never shows. */
export function MIcon({ name, size = 16, fill = false, className = '' }: { name: string; size?: number; fill?: boolean; className?: string }) {
  useEffect(ensureMaterialIcons, [])
  return (
    <span
      aria-hidden
      className={`material-symbols-rounded inline-block shrink-0 select-none overflow-hidden leading-none ${className}`}
      style={{
        fontSize: size,
        width: size,
        height: size,
        fontVariationSettings: `'FILL' ${fill ? 1 : 0}, 'wght' 500, 'opsz' ${size <= 20 ? 20 : 24}`,
      }}
    >
      {safeIcon(name)}
    </span>
  )
}
