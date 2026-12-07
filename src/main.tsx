import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './lib/auth'
import { InsightsTracker } from './lib/insights'
import './index.css'

// StoreProvider lives inside App (around the app shell and the monday embed),
// not here.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      {/* Anonymous view tracking (live site only) — see lib/insights.ts */}
      <InsightsTracker />
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
