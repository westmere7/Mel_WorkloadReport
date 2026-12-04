import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { SiteFooter } from './SiteFooter'
import { useLocation } from 'react-router-dom'
import { LogIn, Moon, Sun, UserCog } from 'lucide-react'
import { Sidebar, MobileNav } from './Sidebar'
import { LoginModal } from './LoginModal'
import { AccountModal } from './AccountModal'
import { AboutModal } from './AboutModal'
import { UpdateNotice } from './UpdateNotice'
import { CardPresenterOverlay } from './CardPresenter'
import { useTheme } from '../lib/theme'
import { useAuth } from '../lib/auth'
import { cx } from '../lib/format'

const TITLES: Record<string, { title: string; subtitle: string }> = {
  '/': { title: '', subtitle: '' },
  '/tasks': { title: 'Task List', subtitle: 'All registered tasks' },
  '/calendar': { title: 'Calendar', subtitle: 'Workload by day, with public holidays' },
  '/help': { title: 'Help', subtitle: '' },
  '/settings': { title: 'Settings', subtitle: 'Manage campaigns, work types and people' },
}

const SIDEBAR_KEY = 'mwr.sidebar'

/** Lets the active page inject content into the header (left of the theme toggle / right of the title). */
type HeaderSlots = { left?: ReactNode; right?: ReactNode }
const HeaderSlotContext = createContext<(slots: HeaderSlots) => void>(() => {})
export const useHeaderSlots = () => useContext(HeaderSlotContext)

export function Layout({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  const meta = TITLES[pathname] ?? { title: '', subtitle: '' }
  const { theme, toggle } = useTheme()
  const { user } = useAuth()

  const [loginOpen, setLoginOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  // About — opened by clicking the RMIT logo wherever it shows.
  const [aboutOpen, setAboutOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === 'collapsed'
    } catch {
      return false
    }
  })
  const toggleSidebar = () =>
    setCollapsed((c) => {
      const next = !c
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? 'collapsed' : 'expanded')
      } catch {
        /* ignore */
      }
      return next
    })

  const [slots, setSlots] = useState<HeaderSlots>({})
  const setHeaderSlots = useCallback((s: HeaderSlots) => setSlots(s), [])

  return (
    <HeaderSlotContext.Provider value={setHeaderSlots}>
      <div className="flex h-screen overflow-hidden bg-surface">
        <Sidebar collapsed={collapsed} onToggle={toggleSidebar} onAbout={() => setAboutOpen(true)} />
        {/* `relative` + `present-column`: the per-card full-screen covers just this
            column (the sidebar stays) and positions the lifted card against it — see
            lib/present.ts. */}
        <div className={cx('present-column relative flex min-w-0 flex-1 flex-col', pathname === '/tasks' ? 'overflow-y-auto' : 'overflow-hidden')}>
          {/* Top bar — wraps to two rows on mobile (title/controls, then the page slots).
              sm:min-h keeps the height identical across pages regardless of subtitle. */}
          <header className="mx-6 mt-6 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-card px-3 py-3 sm:min-h-20 sm:gap-x-4 sm:px-5 sm:py-4">
            {/* Title / brand cluster */}
            <div className="order-1 flex min-w-0 items-center gap-3">
              {/* Brand mark on mobile, where the sidebar rail is hidden. */}
              <button type="button" onClick={() => setAboutOpen(true)} title="About GCMC Dashboard" className="shrink-0 md:hidden">
                <img src="/RMIT_red.svg" alt="RMIT — about this dashboard" className="h-7 w-auto" />
              </button>
              {/* When collapsed, the sidebar rail drops its logo + name — show them here
                  (full-colour on the light header, red/white on the dark one). */}
              {collapsed && (
                <div className="hidden items-center gap-2.5 md:flex">
                  <button
                    type="button"
                    onClick={() => setAboutOpen(true)}
                    title="About GCMC Dashboard"
                    className="flex items-center gap-2.5 rounded-lg text-left transition hover:opacity-80"
                  >
                    <img src="/RMIT_full.svg" alt="RMIT" className="h-8 w-auto shrink-0 dark:hidden" />
                    <img src="/RMIT_red.svg" alt="RMIT" className="hidden h-8 w-auto shrink-0 dark:block" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold leading-tight text-ink">GCMC</p>
                      <p className="text-[11px] leading-tight text-muted">Dashboard</p>
                    </div>
                  </button>
                  {(meta.title || slots.left) && <span className="mx-1 h-9 self-center border-l border-line" />}
                </div>
              )}
              {meta.title && (
                <div className="flex min-w-0 flex-col justify-center">
                  <h1 className="truncate text-base font-bold text-ink sm:text-lg">{meta.title}</h1>
                  {meta.subtitle && <p className="hidden truncate text-xs text-muted sm:block">{meta.subtitle}</p>}
                </div>
              )}
              {/* Page-injected left slot (e.g. the dashboard's function filter) —
                  hidden on mobile to keep the top row compact */}
              {slots.left && <div className="hidden items-center sm:flex">{slots.left}</div>}
            </div>

            {/* Controls cluster (theme + auth) */}
            <div
              className={cx(
                'order-2 flex shrink-0 items-center gap-2 sm:order-3 sm:gap-3',
                slots.right ? 'ml-auto sm:ml-0' : 'ml-auto',
              )}
            >
              {/* Separator to set the page controls apart from the theme/auth toggles */}
              <span className="h-6 w-px self-center bg-line" aria-hidden="true" />

              <button
                onClick={toggle}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-card text-muted transition hover:text-ink"
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              {user ? (
                <button
                  onClick={() => setAccountOpen(true)}
                  className="flex h-9 items-center gap-2 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-muted transition hover:text-ink"
                  title={`Signed in as ${user} — account settings`}
                >
                  <UserCog className="h-4 w-4" />
                  <span className="hidden max-w-[120px] truncate sm:inline">{user}</span>
                </button>
              ) : (
                <button
                  onClick={() => setLoginOpen(true)}
                  className="flex h-9 items-center gap-2 rounded-xl bg-rmit-navy px-3.5 text-sm font-semibold text-white transition hover:bg-navy-700 dark:bg-navy-300 dark:hover:bg-navy-200"
                  title="Sign in to edit"
                >
                  <LogIn className="h-4 w-4" />
                  Sign in
                </button>
              )}
            </div>

            {/* Page-injected slots (function filter + span filter) — on mobile, shown in
                full-width second row so function selection is accessible */}
            {(slots.left || slots.right) && (
              <div className="order-3 flex w-full flex-wrap items-center justify-between gap-2 sm:order-2 sm:ml-auto sm:w-auto">
                {slots.left && <div className="flex items-center sm:hidden">{slots.left}</div>}
                {slots.right && <div className="flex items-center">{slots.right}</div>}
              </div>
            )}
          </header>

          {/* Extra bottom padding on mobile so content clears the fixed bottom nav. */}
          {/* `data-page`: the hover lift is an affordance for "this card opens full
              screen", which is the dashboard only — the task list's filter panel and
              table are cards too and must stay put (see index.css). */}
          <main
            data-page={pathname}
            className={cx('p-6 pb-24 pt-4 md:pb-2', pathname === '/tasks' ? 'flex-none' : 'flex-1 overflow-y-auto')}
          >
            {children}
            <SiteFooter className="mt-10 md:hidden" />
          </main>
          {/* The footer, always in view under the content (computers; phones get it at the end
              of the page, clear of the bottom nav). Sticky for the task list, whose column scrolls. */}
          <div className="sticky bottom-0 z-10 hidden shrink-0 bg-surface px-6 pb-4 pt-2 md:block">
            <SiteFooter compact />
          </div>
          {/* Per-card full-screen — null unless a card is presented. */}
          <CardPresenterOverlay />
          {/* Bottom navigation — mobile only (the sidebar is hidden there). */}
          <MobileNav />
        </div>
      </div>
      <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} />
      <AccountModal open={accountOpen} onClose={() => setAccountOpen(false)} />
      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
      {/* Floating "new version is live" toast — polls version.json, never force-reloads. */}
      <UpdateNotice />
    </HeaderSlotContext.Provider>
  )
}
