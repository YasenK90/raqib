import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { LocaleProvider } from './contexts/LocaleContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Layout } from './components/Layout';
// Sanctioned additive line (CLAUDE.md v2.2 Principle 2 exception):
// cosmetic route-transition bar, runs on auth + app routes. No logic changed.
import { RouteProgress } from './components/RouteProgress';

// Auth Pages
import { Login } from './pages/Login';
import { Signup } from './pages/Signup';
import { ForgotPassword } from './pages/ForgotPassword';
import { AuthCallback } from './pages/AuthCallback';
import { Landing } from './pages/landing/Landing';

// Protected Pages
import { Dashboard } from './pages/Dashboard';
import { Domains } from './pages/Domains';
import { DomainDetail } from './pages/DomainDetail';
import { Groups } from './pages/Groups';
import { Incidents } from './pages/Incidents';
import { Maintenance } from './pages/Maintenance';
import { Billing } from './pages/Billing';
import { Invoices } from './pages/Invoices';
import { Settings } from './pages/Settings';
import { Team } from './pages/Team';
import { AcceptInvite } from './pages/AcceptInvite';

// Admin Pages
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminWorkspaces = lazy(() => import('./pages/admin/AdminWorkspaces').then((m) => ({ default: m.AdminWorkspaces })));
const AdminDomains = lazy(() => import('./pages/admin/AdminDomains').then((m) => ({ default: m.AdminDomains })));
const AdminIncidents = lazy(() => import('./pages/admin/AdminIncidents').then((m) => ({ default: m.AdminIncidents })));

const adminFallback = (
  <div className="p-6">
    <div className="h-8 w-48 animate-pulse rounded-[2px] bg-muted" />
  </div>
);

export default function App() {
  return (
    <AuthProvider>
      <LocaleProvider>
        <BrowserRouter>
          <RouteProgress />
          <Routes>
            {/* Public Routes */}
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/invite" element={<AcceptInvite />} />

            {/* Protected Area */}
            <Route element={<ProtectedRoute />}>
              <Route element={<Layout />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/domains" element={<Domains />} />
                <Route path="/domains/:id" element={<DomainDetail />} />
                <Route path="/groups" element={<Groups />} />
                <Route path="/incidents" element={<Incidents />} />
                <Route path="/maintenance" element={<Maintenance />} />
                <Route path="/billing" element={<Billing />} />
                <Route path="/billing/invoices" element={<Invoices />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/team" element={<Team />} />

                {/* Admin Routes */}
                <Route path="/admin" element={<Suspense fallback={adminFallback}><AdminDashboard /></Suspense>} />
                <Route path="/admin/workspaces" element={<Suspense fallback={adminFallback}><AdminWorkspaces /></Suspense>} />
                <Route path="/admin/domains" element={<Suspense fallback={adminFallback}><AdminDomains /></Suspense>} />
                <Route path="/admin/incidents" element={<Suspense fallback={adminFallback}><AdminIncidents /></Suspense>} />
              </Route>
            </Route>

            {/* Catch-all */}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
      </LocaleProvider>
    </AuthProvider>
  );
}
