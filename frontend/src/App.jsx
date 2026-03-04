import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Layout } from './components/Layout';

// Auth Pages
import { Login } from './pages/Login';
import { Signup } from './pages/Signup';

// Protected Pages (Placeholders for now)
const Dashboard = () => <div className="glass-panel"><h1 className="text-2xl font-bold mb-4">Dashboard</h1><p className="text-text-muted">Overview coming soon.</p></div>;
const Domains = () => <div className="glass-panel"><h1 className="text-2xl font-bold mb-4">Domains</h1><p className="text-text-muted">Domain list coming soon.</p></div>;
const DomainDetail = () => <div className="glass-panel"><h1 className="text-2xl font-bold mb-4">Domain Detail</h1><p className="text-text-muted">Domain view coming soon.</p></div>;
const Clients = () => <div className="glass-panel"><h1 className="text-2xl font-bold mb-4">Clients</h1><p className="text-text-muted">Clients management coming soon.</p></div>;
const Incidents = () => <div className="glass-panel"><h1 className="text-2xl font-bold mb-4">Incidents</h1><p className="text-text-muted">Incident feed coming soon.</p></div>;
const Billing = () => <div className="glass-panel"><h1 className="text-2xl font-bold mb-4">Billing</h1><p className="text-text-muted">Billing view coming soon.</p></div>;
const Settings = () => <div className="glass-panel"><h1 className="text-2xl font-bold mb-4">Settings</h1><p className="text-text-muted">Settings view coming soon.</p></div>;

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Auth Routes */}
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/forgot-password" element={<div className="p-8 text-center">Forgot password currently unsupported without email setup.</div>} />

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
            </Route>
          </Route>

          {/* Catch-all */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
