import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Layout } from './components/Layout';

// Auth Pages
import { Login } from './pages/Login';
import { Signup } from './pages/Signup';

// Protected Pages
import { Dashboard } from './pages/Dashboard';
import { Domains } from './pages/Domains';
import { DomainDetail } from './pages/DomainDetail';
import { Clients } from './pages/Clients';
import { Incidents } from './pages/Incidents';
import { Billing } from './pages/Billing';
import { Settings } from './pages/Settings';

// Admin Pages
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AdminAgencies } from './pages/admin/AdminAgencies';
import { AdminDomains } from './pages/admin/AdminDomains';
import { AdminIncidents } from './pages/admin/AdminIncidents';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Auth Routes */}
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/forgot-password" element={
            <div className="min-h-screen flex items-center justify-center p-4">
              <div className="glass-panel max-w-md w-full text-center p-8">
                <h2 className="mb-4">Password Reset</h2>
                <p className="text-secondary">Forgot password is currently unsupported without email setup.</p>
              </div>
            </div>
          } />

          {/* Protected Area */}
          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/domains" element={<Domains />} />
              <Route path="/domains/:id" element={<DomainDetail />} />
              <Route path="/clients" element={<Clients />} />
              <Route path="/incidents" element={<Incidents />} />
              <Route path="/billing" element={<Billing />} />
              <Route path="/settings" element={<Settings />} />

              {/* Admin Routes */}
              <Route path="/admin" element={<AdminDashboard />} />
              <Route path="/admin/agencies" element={<AdminAgencies />} />
              <Route path="/admin/domains" element={<AdminDomains />} />
              <Route path="/admin/incidents" element={<AdminIncidents />} />
            </Route>
          </Route>

          {/* Catch-all */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
