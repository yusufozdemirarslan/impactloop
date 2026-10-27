import type { ReactNode } from 'react'
import { Route, Routes } from 'react-router'
import { RoleProvider } from './components/layout/RoleContext'
import { AppShell } from './components/layout/AppShell'
import { DemoNoticeProvider } from './components/ui/DemoNotice'
import { RoleGate } from './components/layout/RoleGate'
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

const gate = (screen: string, el: ReactNode) => <RoleGate screen={screen}>{el}</RoleGate>

export default function App() {
  return (
    <RoleProvider>
      <DemoNoticeProvider>
        <AppShell>
          <Routes>
            <Route path="/" element={gate('home', <HomePage />)} />
            <Route path="/ask" element={gate('ask', <AskPage />)} />
            <Route path="/interventions" element={gate('interventions', <InterventionsPage />)} />
            <Route path="/interventions/:id" element={gate('interventions', <InterventionDetailPage />)} />
            <Route path="/log" element={gate('log', <LogInterventionPage />)} />
            <Route path="/check-ins" element={gate('checkins', <CheckInsPage />)} />
            <Route path="/teams" element={gate('teams', <TeamsPage />)} />
            <Route path="/teams/:id" element={gate('teams', <TeamResultsPage />)} />
            <Route path="/playbook" element={gate('playbook', <PlaybookPage />)} />
            <Route path="/summary" element={gate('summary', <LeadershipSummaryPage />)} />
            <Route path="/review" element={gate('review', <ReviewQueuePage />)} />
            <Route path="/data-guide" element={gate('dataguide', <DataGuidePage />)} />
            <Route path="/library" element={gate('library', <LibraryPage />)} />
            <Route path="/menu" element={gate('menu', <MenuPage />)} />
            <Route path="/admin" element={gate('admin', <AdminPage />)} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </AppShell>
      </DemoNoticeProvider>
    </RoleProvider>
  )
}
