import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import '@fontsource-variable/archivo'
import '@fontsource-variable/archivo/wght-italic.css'
// The optical-size axis gives headings Source Serif's display cut.
import '@fontsource-variable/source-serif-4/opsz.css'
import '@fontsource-variable/source-serif-4/opsz-italic.css'
import './styles/global.css'
import App from './App'
import { noteHistoryAction } from './lib/api'
import RenderErrorPage from './pages/RenderErrorPage'

// A chunk that a deployment made since this tab opened has replaced is gone: load the app again (the unsaved-input
// guard still asks first). Not offline or while the page is being left, and at most once a minute, so a chunk still
// missing after a fresh load shows the error page instead of reloading over and over.
window.addEventListener('vite:preloadError', () => {
  if (!navigator.onLine || document.visibilityState !== 'visible') return
  try {
    if (Date.now() - Number(sessionStorage.getItem('chunk-reload')) < 60_000) return
    sessionStorage.setItem('chunk-reload', String(Date.now()))
  } catch {
    return
  }
  window.location.reload()
})

// A data router, so a page with unsaved changes can hold a page change until the reader confirms it (UX-03), and Back and
// Forward can return to where the reader was on a page (UX-07). Every path goes to App, whose own routes choose the
// screen as before; addresses stay plain paths the server guards (D14). A screen that fails to draw shows the app's own
// error page (K7).
const router = createBrowserRouter([{ path: '*', element: <App />, errorElement: <RenderErrorPage /> }])
// A page that Back or Forward reopens draws from the responses it last loaded while it loads again (src/lib/api.ts).
router.subscribe((state) => noteHistoryAction(state.historyAction))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
