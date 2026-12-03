// ─────────────────────────────────────────────────────────────────────────────
// Material Symbols (Rounded) for Videos Hub categories. Only the icons in
// MATERIAL_ICONS are downloaded — Google Fonts serves a subset font built from
// `icon_names`, so the picker offers exactly what's loaded. A stored icon that
// isn't in the list renders as the fallback, never as its ligature text.
// ─────────────────────────────────────────────────────────────────────────────

/** Icons the category picker offers, grouped for browsing (order = picker order). */
export const MATERIAL_ICON_GROUPS: { label: string; icons: string[] }[] = [
  {
    label: 'Study & research',
    icons: ['school', 'backpack', 'menu_book', 'auto_stories', 'history_edu', 'science', 'biotech', 'psychology', 'lightbulb', 'calculate', 'computer', 'code', 'engineering', 'architecture', 'construction', 'rocket_launch'],
  },
  {
    label: 'People & community',
    icons: ['groups', 'diversity_3', 'person', 'emoji_people', 'handshake', 'volunteer_activism', 'favorite', 'celebration', 'forum', 'record_voice_over', 'accessibility_new', 'health_and_safety'],
  },
  {
    label: 'Media & creative',
    icons: ['movie', 'videocam', 'smart_display', 'live_tv', 'theaters', 'movie_filter', 'photo_camera', 'palette', 'brush', 'music_note', 'mic', 'podcasts', 'theater_comedy', 'campaign', 'newspaper', 'article'],
  },
  {
    label: 'Places & world',
    icons: ['public', 'language', 'travel_explore', 'flight', 'map', 'location_city', 'apartment', 'home', 'park', 'eco', 'forest', 'water_drop', 'recycling', 'sunny', 'nightlife', 'pets'],
  },
  {
    label: 'Work & more',
    icons: ['work', 'business_center', 'storefront', 'trending_up', 'workspace_premium', 'emoji_events', 'star', 'bolt', 'auto_awesome', 'explore', 'diamond', 'verified', 'event', 'sports_soccer', 'fitness_center', 'restaurant', 'local_cafe', 'interests', 'category'],
  },
]

export const MATERIAL_ICONS: string[] = MATERIAL_ICON_GROUPS.flatMap((g) => g.icons)
const KNOWN = new Set(MATERIAL_ICONS)
export const FALLBACK_ICON = 'movie'

/** `name` if the loaded font has it, else the fallback. */
export const safeIcon = (name: string | undefined) => (name && KNOWN.has(name) ? name : FALLBACK_ICON)

/** "volunteer_activism" → "Volunteer activism" (for titles / search). */
export const iconLabel = (name: string) => name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

/** Adds the Google Fonts stylesheet once (subset to MATERIAL_ICONS; names must be sorted). */
export function ensureMaterialIcons() {
  if (typeof document === 'undefined' || document.getElementById('material-symbols')) return
  const names = [...KNOWN].sort().join(',')
  const link = document.createElement('link')
  link.id = 'material-symbols'
  link.rel = 'stylesheet'
  link.href = `https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..24,400..600,0..1,0&icon_names=${names}&display=block`
  document.head.appendChild(link)
}
