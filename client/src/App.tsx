import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { ShellLayout } from './components/ShellLayout';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { ReportLostPage } from './pages/ReportLostPage';
import { ReportFoundPage } from './pages/ReportFoundPage';
import { AllReportsPage } from './pages/AllReportsPage';
import { InvestigationCentrePage } from './pages/InvestigationCentrePage';
import { PotentialMatchesPage } from './pages/PotentialMatchesPage';
import { MatchDetailsPage } from './pages/MatchDetailsPage';
import { OwnershipVerificationPage } from './pages/OwnershipVerificationPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { RecoveryHandoverPage } from './pages/RecoveryHandoverPage';
import { HistoryPage } from './pages/HistoryPage';
import { ModeratorPage } from './pages/ModeratorPage';

export const AppRoutes: React.FC = () => (
  <Routes>
    <Route path="/" element={<LandingPage />} />
    <Route
      path="/*"
      element={
        <ShellLayout>
          <Routes>
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/report/lost" element={<ReportLostPage />} />
            <Route path="/report/found" element={<ReportFoundPage />} />
            <Route path="/reports" element={<AllReportsPage />} />
            <Route path="/investigations" element={<InvestigationCentrePage />} />
            <Route path="/investigations/:id" element={<InvestigationCentrePage />} />
            <Route path="/matches" element={<PotentialMatchesPage />} />
            <Route path="/matches/:id" element={<MatchDetailsPage />} />
            <Route path="/verification" element={<OwnershipVerificationPage />} />
            <Route path="/verification/:sessionId" element={<OwnershipVerificationPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/recovery" element={<RecoveryHandoverPage />} />
            <Route path="/recovery/:id" element={<RecoveryHandoverPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/moderator" element={<ModeratorPage />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </ShellLayout>
      }
    />
  </Routes>
);

export const App: React.FC = () => (
  <AppProvider>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  </AppProvider>
);

export default App;
