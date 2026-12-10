import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { UserRole } from '../shared/types';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { HomePage } from './pages/HomePage';
import { SetupPage } from './pages/SetupPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterAmbulancePage } from './pages/RegisterAmbulancePage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { OperatorDashboardPage } from './pages/OperatorDashboardPage';
import { JunctionMonitorPage } from './pages/JunctionMonitorPage';
import { HistoryReportsPage } from './pages/HistoryReportsPage';

function RequireRole({
  roles,
  children,
}: {
  roles: UserRole[];
  children: React.ReactElement;
}) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12 text-center text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (!roles.includes(user.role)) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12">
        <div className="rounded border border-red-200 bg-white p-6 text-center">
          <h1 className="text-lg font-bold text-navy-900">Access Restricted</h1>
          <p className="mt-2 text-sm text-slate-600">
            Your role ({user.role.replace('_', ' ')}) does not have permission to view this page.
          </p>
        </div>
      </div>
    );
  }
  return children;
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <div className="min-h-screen bg-slate-50 text-slate-900">
          <Navbar />
          <main>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/setup" element={<SetupPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterAmbulancePage />} />
              <Route
                path="/admin"
                element={
                  <RequireRole roles={['super_admin', 'office_team']}>
                    <AdminDashboardPage />
                  </RequireRole>
                }
              />
              <Route
                path="/operator"
                element={
                  <RequireRole roles={['ambulance_operator']}>
                    <OperatorDashboardPage />
                  </RequireRole>
                }
              />
              <Route
                path="/junctions"
                element={
                  <RequireRole roles={['super_admin', 'office_team', 'ambulance_operator']}>
                    <JunctionMonitorPage />
                  </RequireRole>
                }
              />
              <Route
                path="/history"
                element={
                  <RequireRole roles={['super_admin', 'office_team', 'ambulance_operator']}>
                    <HistoryReportsPage />
                  </RequireRole>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
