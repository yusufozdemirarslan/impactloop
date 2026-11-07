import { useEffect, type ReactNode } from 'react'
import { Route, Routes, ScrollRestoration } from 'react-router'
import { HOME_PATH } from '../shared/access'
import { AuthProvider } from './components/layout/AuthContext'
import { AppShell } from './components/layout/AppShell'
import { RoleGate } from './components/layout/RoleGate'
import { ToastProvider } from './components/ui/Toast'
import { UnsavedChangesProvider } from './lib/unsaved'
import HomePage from './pages/HomePage'
import AskPage from './pages/AskPage'
import InterventionsPage from './pages/InterventionsPage'
import InterventionDetailPage from './pages/InterventionDetailPage'
import LogInterventionPage from './pages/LogInterventionPage'
import CheckInsPage from './pages/CheckInsPage'
import TeamsPage from './pages/TeamsPage'
import TeamResultsPage from './pages/TeamResultsPage'
import PlaybookPage from './pages/PlaybookPage'
import LeadershipSummaryPage from './pages/LeadershipSummaryPage'
import ReviewQueuePage from './pages/ReviewQueuePage'
import DataGuidePage from './pages/DataGuidePage'
import LibraryPage from './pages/LibraryPage'
import MenuPage from './pages/MenuPage'
import AdminPage from './pages/AdminPage'
import NotFoundPage from './pages/NotFoundPage'
import LoginPage from './pages/LoginPage'
import WelcomePage from './pages/WelcomePage'

const gate = (screen: string, el: ReactNode) => <RoleGate screen={screen}>{el}</RoleGate>

/** "/" is the public landing page, which the server sends (landing.html); a link inside the app that reaches it loads it. */
function LandingPage() {
  useEffect(() => window.location.reload(), [])
  return null
}

function SignedIn() {
  return (
    <AuthProvider>
      <AppShell>
        {/* Matched in their letter case, as the server matches addresses: /APP or /Teams/C is Page not found there, and so
            here too, instead of a screen under that title (auth-4). */}
        <Routes>
          <Route caseSensitive path={HOME_PATH} element={gate('home', <HomePage />)} />
          <Route caseSensitive path="/ask" element={gate('ask', <AskPage />)} />
          <Route caseSensitive path="/interventions" element={gate('interventions', <InterventionsPage />)} />
          <Route caseSensitive path="/interventions/:id" element={gate('interventions', <InterventionDetailPage />)} />
          <Route caseSensitive path="/log" element={gate('log', <LogInterventionPage />)} />
          <Route caseSensitive path="/check-ins" element={gate('checkins', <CheckInsPage />)} />
          <Route caseSensitive path="/teams" element={gate('teams', <TeamsPage />)} />
          <Route caseSensitive path="/teams/:id" element={gate('teams', <TeamResultsPage />)} />
          <Route caseSensitive path="/playbook" element={gate('playbook', <PlaybookPage />)} />
          <Route caseSensitive path="/summary" element={gate('summary', <LeadershipSummaryPage />)} />
          <Route caseSensitive path="/review" element={gate('review', <ReviewQueuePage />)} />
          <Route caseSensitive path="/data-guide" element={gate('dataguide', <DataGuidePage />)} />
          <Route caseSensitive path="/library" element={gate('library', <LibraryPage />)} />
          <Route caseSensitive path="/menu" element={gate('menu', <MenuPage />)} />
          <Route caseSensitive path="/admin" element={gate('admin', <AdminPage />)} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </AppShell>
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
