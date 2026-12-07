import { Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { NewTaskProvider } from './components/NewTaskModal'
import { StoreProvider, useStore } from './data/store'
import { useAuth } from './lib/auth'
import { CardPresenterProvider } from './components/CardPresenter'
import { Dashboard } from './pages/Dashboard'
import { HelpPage } from './pages/Help'
import { VideosHubPage } from './pages/VideosHub'
import { PublicationViewPage } from './pages/PublicationView'
import { TaskList } from './pages/TaskList'
import { CalendarPage } from './pages/Calendar'
import { SettingsPage } from './pages/Settings'
import { MondayItemViewPage } from './pages/MondayItemView'

export default function App() {
  return (
    <Routes>
      {/* monday.com Item View — the item's "Assets" tab (iframe in a monday item card,
          or ?itemId= standalone). Store only (live task data), no app chrome. */}
      <Route
        path="/embed/item"
        element={
          <StoreProvider>
            <MondayItemViewPage />
          </StoreProvider>
        }
      />

      {/* GCMC Videos Hub — a dedicated, public page: store only, with its own sidebar
          (categories) and none of the app's sidebar or header. /videos/settings is its
          signed-in-only Settings (add videos that aren't on a task; overview table). */}
      <Route
        path="/videos/*"
        element={
          <StoreProvider>
            <VideosHubPage />
          </StoreProvider>
        }
      />

      {/* GCMC PublicationView — the team's PDFs (on tasks' asset lines; files in Cloudflare R2). Public, store only, like VideoView. */}
      <Route
        path="/publications/*"
        element={
          <StoreProvider>
            <PublicationViewPage />
          </StoreProvider>
        }
      />

      {/* Everything else runs inside the app shell (store + chrome). */}
      <Route element={<StoreShell />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/tasks" element={<TaskList />} />
        {/* Public like the dashboard — a year of workload as a heatmap. */}
        <Route path="/calendar" element={<CalendarPage />} />
        {/* Public like the dashboard — reading the manual needs no sign-in. */}
        <Route path="/help" element={<HelpPage />} />
        <Route
          path="/settings"
          element={
            <EditGate>
              <SettingsPage />
            </EditGate>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

/** Sign-in gate for edit-only pages (Settings). */
function EditGate({ children }: { children: React.ReactNode }) {
  const { canEdit } = useAuth()
  return canEdit ? <>{children}</> : <Navigate to="/" replace />
}

/** The app chrome: store + new-task modal + sidebar/header + data-loading gate. */
function StoreShell() {
  return (
    <StoreProvider>
      <NewTaskProvider>
        <CardPresenterProvider>
          <Layout>
            <ShellBody />
          </Layout>
        </CardPresenterProvider>
      </NewTaskProvider>
    </StoreProvider>
  )
}

function ShellBody() {
  const { loading, error } = useStore()
  return (
    <>
      {error && (
        <div className="mb-4 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-700 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-300">
          <strong className="font-semibold">Couldn’t load data:</strong> {error}
        </div>
      )}
      {loading ? (
        <div className="flex h-full items-center justify-center text-sm text-muted">
          Loading workload…
        </div>
      ) : (
        <Outlet />
      )}
    </>
  )
}
