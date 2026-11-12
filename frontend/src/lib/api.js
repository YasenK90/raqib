// API Helper functions to interact with the Express backend

import { supabase } from './supabase';

const API_BASE = '/api'; // Proxied by Vite to our backend

// Active workspace ID — set by AuthContext on workspace switch
let activeWorkspaceId = null;

export function setActiveWorkspaceId(id) {
    activeWorkspaceId = id;
}

export function getActiveWorkspaceId() {
    return activeWorkspaceId;
}

async function fetchApi(endpoint, options = {}) {
    const { data: { session } } = await supabase.auth.getSession();

    const headers = {
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        ...(activeWorkspaceId ? { 'X-Workspace-Id': activeWorkspaceId } : {}),
        ...options.headers,
    };

    const response = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        headers,
    });

    // Binary downloads (CSV/PDF exports) come back as a Blob; everything
    // else is JSON. Both paths fail with the server's message when !ok.
    if (options.responseType === 'blob') {
        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.message || data.error || 'API request failed');
        }
        return response.blob();
    }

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
        updateWorkspace: (data) => fetchApi('/auth/workspace', { method: 'PATCH', body: JSON.stringify(data) }),
        updateProfile: (data) => fetchApi('/auth/profile', { method: 'PATCH', body: JSON.stringify(data) }),
        workspaces: () => fetchApi('/auth/workspaces'),
    },

    // Maintenance windows — periods when incidents are still recorded but no
    // alert goes out. Mutation is owner/admin server-side.
    maintenance: {
        list: () => fetchApi('/maintenance'),
        create: (data) => fetchApi('/maintenance', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => fetchApi(`/maintenance/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
        remove: (id) => fetchApi(`/maintenance/${id}`, { method: 'DELETE' }),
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
        check: (id) => fetchApi(`/domains/${id}/check`, { method: 'POST' }),
        uptime: (id) => fetchApi(`/domains/${id}/uptime`),
    },

    // Baselines
    baselines: {
        get: (domainId) => fetchApi(`/baselines/${domainId}`),
        reset: (domainId) => fetchApi(`/baselines/${domainId}/reset`, { method: 'POST' }),
    },

    // Invites
    invites: {
        list: (workspaceId) => fetchApi(`/workspaces/${workspaceId}/invites`),
        create: (workspaceId, data) => fetchApi(`/workspaces/${workspaceId}/invites`, { method: 'POST', body: JSON.stringify(data) }),
        revoke: (workspaceId, inviteId) => fetchApi(`/workspaces/${workspaceId}/invites/${inviteId}`, { method: 'DELETE' }),
        accept: (token) => fetchApi('/invites/accept', { method: 'POST', body: JSON.stringify({ token }) }),
    },

    // Groups
    groups: {
        list: () => fetchApi('/groups'),
        get: (id) => fetchApi(`/groups/${id}`),
        create: (data) => fetchApi('/groups', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => fetchApi(`/groups/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
        delete: (id) => fetchApi(`/groups/${id}`, { method: 'DELETE' }),
    },

    // Incidents
    incidents: {
        list: (params) => {
            const query = new URLSearchParams(params).toString();
            return fetchApi(`/incidents?${query}`);
        },
        // Server-rendered CSV (same filters as list, capped server-side).
        exportCsv: (params) => {
            const query = new URLSearchParams(params).toString();
            return fetchApi(`/incidents/export?${query}`, { responseType: 'blob' });
        },
        acknowledge: (id) => fetchApi(`/incidents/${id}/acknowledge`, { method: 'POST' }),
        // resolution: 'accepted' (page legitimately changed — promotes the flagged
        // state to the new baseline) or 'false_positive' (detector was wrong —
        // baseline untouched). Defacement only; everything else auto-resolves.
        resolve: (id, resolution) => fetchApi(`/incidents/${id}/resolve`, {
            method: 'POST',
            body: JSON.stringify({ resolution })
        }),
    },

    // Billing
    billing: {
        plans: () => fetchApi('/billing/plans'),
        current: () => fetchApi('/billing/current'),
        checkout: (data) => fetchApi('/billing/checkout', { method: 'POST', body: JSON.stringify(data) }),
        cancel: () => fetchApi('/billing/cancel', { method: 'POST' }),
        reactivate: () => fetchApi('/billing/reactivate', { method: 'POST' }),
        invoices: (params = {}) => {
            const query = new URLSearchParams(params).toString();
            return fetchApi(`/billing/invoices?${query}`);
        },
    },

    // Notifications
    notifications: {
        list: () => fetchApi('/notifications'),
        markRead: () => fetchApi('/notifications/read', { method: 'PUT' }),
        markOneRead: (id) => fetchApi('/notifications/read', { method: 'PUT', body: JSON.stringify({ id }) }),
    },

    // Public status pages (unauthenticated) + the Settings editor surface
    publicStatus: (slug) => fetchApi(`/public/status/${encodeURIComponent(slug)}`),
    auditLogs: (params) => {
        const query = new URLSearchParams(params).toString();
        return fetchApi(`/audit-logs?${query}`);
    },
    publicStatusByHost: (hostname) => fetchApi(`/public/status/by-host/${encodeURIComponent(hostname)}`),
    statusPage: {
        get: () => fetchApi('/status-page'),
        update: (data) => fetchApi('/status-page', { method: 'PUT', body: JSON.stringify(data) }),
        verifyDomain: () => fetchApi('/status-page/custom-domain/verify', { method: 'POST' }),
        deleteSubscriber: (id) => fetchApi(`/status-page/subscribers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
        resendConfirmation: (id) => fetchApi(`/status-page/subscribers/${encodeURIComponent(id)}/resend`, { method: 'POST' }),
    },

    // Workspace API keys (public API credentials)
    keys: {
        list: () => fetchApi('/keys'),
        create: (data) => fetchApi('/keys', { method: 'POST', body: JSON.stringify(data) }),
        revoke: (id) => fetchApi(`/keys/${id}`, { method: 'DELETE' }),
    },

    // On-call schedule (one weekly rotation per workspace)
    oncall: {
        get: () => fetchApi('/oncall'),
        update: (data) => fetchApi('/oncall', { method: 'PUT', body: JSON.stringify(data) }),
    },

    // Heartbeats (cron monitoring for the customer's own jobs)
    heartbeats: {
        list: () => fetchApi('/heartbeats'),
        create: (data) => fetchApi('/heartbeats', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => fetchApi(`/heartbeats/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
        remove: (id) => fetchApi(`/heartbeats/${id}`, { method: 'DELETE' }),
    },

    // Admin
    admin: {
        stats: () => fetchApi('/admin/stats'),
        workspaces: {
            list: (params = {}) => {
                const query = new URLSearchParams(params).toString();
                return fetchApi(`/admin/workspaces${query ? `?${query}` : ''}`);
            },
            get: (id) => fetchApi(`/admin/workspaces/${id}`),
            update: (id, data) => fetchApi(`/admin/workspaces/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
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
