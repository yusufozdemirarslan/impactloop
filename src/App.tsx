import { Suspense, use, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { matchPath, Route, Routes, ScrollRestoration, useLocation } from 'react-router'
import { HOME_PATH } from '../shared/access'
import { AuthProvider } from './components/layout/AuthContext'
import { AppShell } from './components/layout/AppShell'
import { RoleGate } from './components/layout/RoleGate'
import { Container } from './components/ui/primitives'
import { Loadable, LoadingState } from './components/ui/states'
import { ToastProvider } from './components/ui/Toast'
import { UnsavedChangesProvider } from './lib/unsaved'
import HomePage from './pages/HomePage'
import AskPage from './pages/AskPage'
import NotFoundPage from './pages/NotFoundPage'
import LoginPage from './pages/LoginPage'
import WelcomePage from './pages/WelcomePage'

/** A screen whose code loads in a chunk of its own (D197, performance guide: split routes); once loaded it draws at once. */
function lazyScreen(load: () => Promise<{ default: ComponentType }>) {
  let Page: ComponentType | undefined
  let loading: Promise<unknown> | undefined
  const preload = () => (loading ??= load().then((m) => (Page = m.default)))
  // Suspends until the code is in, then draws the same element: the screen never remounts (its router state, focus and
  // input stay), whichever render the load completes in.
  const Screen = () => {
    if (!Page) use(preload())
    return Page ? <Page /> : null
  }
  return Object.assign(Screen, { preload })
}

// Matched in their letter case, as the server matches addresses: /APP or /Teams/C is Page not found there, and so here
// too, instead of a screen under that title (auth-4).
const SCREENS: [path: string, screen: string, Page: ComponentType & { preload?: () => Promise<unknown> }][] = [
  [HOME_PATH, 'home', HomePage],
  ['/ask', 'ask', AskPage],
  ['/interventions', 'interventions', lazyScreen(() => import('./pages/InterventionsPage'))],
  ['/interventions/:id', 'interventions', lazyScreen(() => import('./pages/InterventionDetailPage'))],
  ['/log', 'log', lazyScreen(() => import('./pages/LogInterventionPage'))],
  ['/check-ins', 'checkins', lazyScreen(() => import('./pages/CheckInsPage'))],
  ['/teams', 'teams', lazyScreen(() => import('./pages/TeamsPage'))],
  ['/teams/:id', 'teams', lazyScreen(() => import('./pages/TeamResultsPage'))],
  ['/playbook', 'playbook', lazyScreen(() => import('./pages/PlaybookPage'))],
  ['/summary', 'summary', lazyScreen(() => import('./pages/LeadershipSummaryPage'))],
  ['/review', 'review', lazyScreen(() => import('./pages/ReviewQueuePage'))],
  ['/data-guide', 'dataguide', lazyScreen(() => import('./pages/DataGuidePage'))],
  ['/library', 'library', lazyScreen(() => import('./pages/LibraryPage'))],
  ['/menu', 'menu', lazyScreen(() => import('./pages/MenuPage'))],
  ['/admin', 'admin', lazyScreen(() => import('./pages/AdminPage'))],
]

// While a later visit's screen loads, main shows the page-level loading state the screens show while their data loads.
const pageLoading = (
  <Loadable state={{ loading: true, reload: () => undefined }} skeleton>
    {() => null}
  </Loadable>
)

const gate = (screen: string, el: ReactNode) => <RoleGate screen={screen}>{el}</RoleGate>

/** "/" is the public landing page, which the server sends (landing.html); a link inside the app that reaches it loads it. */
function LandingPage() {
  useEffect(() => window.location.reload(), [])
  return null
}

function SignedIn() {
  // A full page load fetches its own screen's code alongside who is signed in, and the shell and the screen then draw in
  // one pass, as before the split: nothing mounts between them, so the screen's ids never depend on timing (D197).
  const { pathname } = useLocation()
  const [first] = useState(() => SCREENS.find(([path]) => matchPath({ path, caseSensitive: true }, pathname))?.[2].preload?.())
  const [ready, setReady] = useState(!first)
  useEffect(() => void first?.finally(() => setReady(true)).catch(() => undefined), [first])
  return (
    <AuthProvider>
      {ready ? (
        <AppShell>
          <Suspense fallback={pageLoading}>
            <Routes>
              {SCREENS.map(([path, screen, Page]) => (
                <Route key={path} caseSensitive path={path} element={gate(screen, <Page />)} />
              ))}
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </AppShell>
      ) : (
        <Container>
          <LoadingState label="Loading ImpactLoop" />
        </Container>
      )}
    </AuthProvider>
  )
}

export default function App() {
  return (
    <ToastProvider>
      {/* Asks before a page change drops an editor's unsaved input (UX-03). */}
      <UnsavedChangesProvider>
        {/* A link opens a page at its top; Back and Forward return to where the reader was on it (UX-07). A page's own
            address updates (a filter, a tab, Ask's conversation) keep the scroll position. */}
        <ScrollRestoration />
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route caseSensitive path="/login" element={<LoginPage />} />
          <Route caseSensitive path="/welcome" element={<WelcomePage />} />
          <Route path="*" element={<SignedIn />} />
        </Routes>
      </UnsavedChangesProvider>
    </ToastProvider>
  )
}
