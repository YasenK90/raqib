// API Helper functions to interact with the Express backend

import { supabase } from './supabase';

const API_BASE = '/api'; // Proxied by Vite to our backend

async function fetchApi(endpoint, options = {}) {
    const { data: { session } } = await supabase.auth.getSession();

    const headers = {
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        ...options.headers,
    };

    const response = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        headers,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(data.message || data.error || 'API request failed');
    }

    return data;
}

export const api = {
    // Auth
    auth: {
        signup: (data) => fetchApi('/auth/signup', { method: 'POST', body: JSON.stringify(data) }),
        login: (data) => fetchApi('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
        logout: () => fetchApi('/auth/logout', { method: 'POST' }),
        me: () => fetchApi('/auth/me'),
        forgotPassword: (email) => fetchApi('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
        updateAgency: (data) => fetchApi('/auth/agency', { method: 'PATCH', body: JSON.stringify(data) }),
    },

    // Stats
    stats: {
        getOverview: () => fetchApi('/incidents/stats'),
    },

    // Domains
    domains: {
        list: () => fetchApi('/domains'),
        get: (id) => fetchApi(`/domains/${id}`),
        create: (data) => fetchApi('/domains', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => fetchApi(`/domains/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
        delete: (id) => fetchApi(`/domains/${id}`, { method: 'DELETE' }),
    },

    // Clients
    clients: {
        list: () => fetchApi('/clients'),
        get: (id) => fetchApi(`/clients/${id}`),
        create: (data) => fetchApi('/clients', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => fetchApi(`/clients/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
        delete: (id) => fetchApi(`/clients/${id}`, { method: 'DELETE' }),
    },

    // Incidents
    incidents: {
        list: (params) => {
            const query = new URLSearchParams(params).toString();
            return fetchApi(`/incidents?${query}`);
        },
    },

    // Billing
    billing: {
        checkout: (data) => fetchApi('/billing/checkout', { method: 'POST', body: JSON.stringify(data) }),
    },

    // Admin
    admin: {
        stats: () => fetchApi('/admin/stats'),
        agencies: {
            list: () => fetchApi('/admin/agencies'),
            get: (id) => fetchApi(`/admin/agencies/${id}`),
            update: (id, data) => fetchApi(`/admin/agencies/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
        },
        domains: (params) => {
            const query = new URLSearchParams(params).toString();
            return fetchApi(`/admin/domains?${query}`);
        },
        incidents: (params) => {
            const query = new URLSearchParams(params).toString();
            return fetchApi(`/admin/incidents?${query}`);
        },
    }
};
