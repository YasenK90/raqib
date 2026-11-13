import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider } from './contexts/AuthContext';
import { LocaleProvider } from './contexts/LocaleContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Layout } from './components/Layout';
// Sanctioned additive line (CLAUDE.md v2.2 Principle 2 exception):
// cosmetic route-transition bar, runs on auth + app routes. No logic changed.
import { RouteProgress } from './components/RouteProgress';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Landing } from './pages/landing/Landing';

// ── Route-level code splitting ──────────────────────────────────────────────
// Landing stays in the entry chunk so an anonymous first paint is instant.
// Everything else — the whole authenticated app (Billing, Maintenance, Team,
// charts' parents, admin) plus the auth pages — is split per route: an
// anonymous visitor to `/` used to download and parse all of it.
const pageFallback = (
  <div className="p-6">
    <div className="h-8 w-48 animate-pulse rounded-[2px] bg-muted" />
  </div>
);

function lazyPage(loader) {
  const Component = lazy(loader);
  return (
    <Suspense fallback={pageFallback}>
      <Component />
    </Suspense>
  );
}

// Auth pages
const LoginPage = lazyPage(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const SignupPage = lazyPage(() => import('./pages/Signup').then((m) => ({ default: m.Signup })));
const ForgotPasswordPage = lazyPage(() => import('./pages/ForgotPassword').then((m) => ({ default: m.ForgotPassword })));
const AuthCallbackPage = lazyPage(() => import('./pages/AuthCallback').then((m) => ({ default: m.AuthCallback })));
const AcceptInvitePage = lazyPage(() => import('./pages/AcceptInvite').then((m) => ({ default: m.AcceptInvite })));
const PublicStatusPage = lazyPage(() => import('./pages/status/PublicStatusPage').then((m) => ({ default: m.PublicStatusPage })));
const SubscriptionConfirm = lazyPage(() => import('./pages/status/SubscriptionNotice').then((m) => ({ default: m.SubscriptionNotice })));

// Root-route host detection: on a custom status-page hostname
// (status.clientname.com) the SPA's root path IS that workspace's public
// status page, not the marketing landing. The app host is baked in at build
// time (VITE_APP_DOMAIN — bare hostname, no scheme or port); any other
// hostname resolves through the backend's by-host lookup. With the variable
// unset (local dev) every host is treated as the app host, so dev roots keep
// rendering the landing and never hit the by-host endpoint.
function RootRoute() {
    const appHost = import.meta.env.VITE_APP_DOMAIN;
    const isAppHost = !appHost || window.location.hostname === appHost;
    return isAppHost ? <Landing /> : <PublicStatusPage byHost />;
}

// Protected pages
const Dashboard = lazyPage(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const Domains = lazyPage(() => import('./pages/Domains').then((m) => ({ default: m.Domains })));
const DomainDetail = lazyPage(() => import('./pages/DomainDetail').then((m) => ({ default: m.DomainDetail })));
const Groups = lazyPage(() => import('./pages/Groups').then((m) => ({ default: m.Groups })));
const Incidents = lazyPage(() => import('./pages/Incidents').then((m) => ({ default: m.Incidents })));
const Maintenance = lazyPage(() => import('./pages/Maintenance').then((m) => ({ default: m.Maintenance })));
const Billing = lazyPage(() => import('./pages/Billing').then((m) => ({ default: m.Billing })));
const Invoices = lazyPage(() => import('./pages/Invoices').then((m) => ({ default: m.Invoices })));
const Settings = lazyPage(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const Team = lazyPage(() => import('./pages/Team').then((m) => ({ default: m.Team })));

// Admin pages
const AdminDashboard = lazyPage(() => import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminWorkspaces = lazyPage(() => import('./pages/admin/AdminWorkspaces').then((m) => ({ default: m.AdminWorkspaces })));
const AdminDomains = lazyPage(() => import('./pages/admin/AdminDomains').then((m) => ({ default: m.AdminDomains })));
const AdminIncidents = lazyPage(() => import('./pages/admin/AdminIncidents').then((m) => ({ default: m.AdminIncidents })));

export default function App() {
  return (
    <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <AuthProvider>
      <LocaleProvider>
        <BrowserRouter>
          <RouteProgress />
          <Routes>
            {/* Public Routes */}
            <Route path="/" element={<RootRoute />} />
            <Route path="/login" element={LoginPage} />
            <Route path="/signup" element={SignupPage} />
            <Route path="/forgot-password" element={ForgotPasswordPage} />
            <Route path="/auth/callback" element={AuthCallbackPage} />
            <Route path="/invite" element={AcceptInvitePage} />
            <Route path="/status/:slug" element={PublicStatusPage} />
            <Route path="/status/:slug/confirm" element={<SubscriptionConfirm mode="confirm" />} />
            <Route path="/status/:slug/unsubscribe" element={<SubscriptionConfirm mode="unsubscribe" />} />

            {/* Protected Area */}
            <Route element={<ProtectedRoute />}>
              <Route element={<Layout />}>
                <Route path="/dashboard" element={Dashboard} />
                <Route path="/domains" element={Domains} />
                <Route path="/domains/:id" element={DomainDetail} />
                <Route path="/groups" element={Groups} />
                <Route path="/incidents" element={Incidents} />
                <Route path="/maintenance" element={Maintenance} />
                <Route path="/billing" element={Billing} />
                <Route path="/billing/invoices" element={Invoices} />
                <Route path="/settings" element={Settings} />
                <Route path="/team" element={Team} />

                {/* Admin Routes */}
                <Route path="/admin" element={AdminDashboard} />
                <Route path="/admin/workspaces" element={AdminWorkspaces} />
                <Route path="/admin/domains" element={AdminDomains} />
                <Route path="/admin/incidents" element={AdminIncidents} />
              </Route>
            </Route>

            {/* Catch-all */}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
      </LocaleProvider>
      </AuthProvider>
    </ThemeProvider>
    </QueryClientProvider>
    </ErrorBoundary>
  );
}
