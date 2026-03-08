import React, { useState, useRef, useEffect, useCallback } from 'react';
import { NavLink, Link, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { Badge } from './ui/Badge';

/* ── SVG icon paths (heroicons outline) ── */
const icons = {
  dashboard:    'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
  domains:      'M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9',
  incidents:    'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
  clients:      'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z',
  billing:      'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z',
  settings:     'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z',
  adminOverview:'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z',
  adminAgencies:'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4',
  adminDomains: 'M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  adminIncidents:'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
  chevronDown:  'M19 9l-7 7-7-7',
  logout:       'M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1',
  menu:         'M4 6h16M4 12h16M4 18h16',
  x:            'M6 18L18 6M6 6l12 12',
  chevronLeft:  'M15 19l-7-7 7-7',
  shield:       'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z',
  team:         'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z',
  bell:         'M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9',
};

function Icon({ name, className = 'w-5 h-5' }) {
  return (
    <svg className={`shrink-0 ${className}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d={icons[name]} />
    </svg>
  );
}

/* ── Navigation config ── */
const mainNav = [
  { name: 'Dashboard', path: '/dashboard',  icon: 'dashboard' },
  { name: 'Domains',   path: '/domains',    icon: 'domains' },
  { name: 'Incidents', path: '/incidents',   icon: 'incidents' },
  { name: 'Clients',   path: '/clients',     icon: 'clients' },
  { name: 'Team',      path: '/team',        icon: 'team' },
  { name: 'Billing',   path: '/billing',     icon: 'billing' },
  { name: 'Settings',  path: '/settings',    icon: 'settings' },
];

const adminNav = [
  { name: 'Overview',      path: '/admin',           icon: 'adminOverview' },
  { name: 'Workspaces',    path: '/admin/agencies',  icon: 'adminAgencies' },
  { name: 'All Domains',   path: '/admin/domains',   icon: 'adminDomains' },
  { name: 'All Incidents', path: '/admin/incidents',  icon: 'adminIncidents' },
];


/* ═══════════════════════════════════════════════════════
   WORKSPACE SWITCHER
   ═══════════════════════════════════════════════════════ */

function WorkspaceSwitcher({ agency, workspaces, onSwitch }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const initial = agency?.name?.charAt(0)?.toUpperCase() || 'W';
  const otherWorkspaces = workspaces.filter(w => w.id !== agency?.id);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2.5 px-3 py-1.5 rounded-[var(--radius-sm)]
                   bg-surface-1 border border-border-default
                   hover:bg-surface-2 hover:border-border-hover
                   transition-all duration-[var(--duration-fast)] cursor-pointer"
      >
        <div className="w-6 h-6 rounded-[var(--radius-xs)] bg-gradient-to-br from-brand-500 to-brand-700
                        flex items-center justify-center text-white text-xs font-bold shrink-0">
          {initial}
        </div>
        <span className="text-[0.8125rem] font-medium text-text-primary max-w-[140px] truncate">
          {agency?.name || 'Workspace'}
        </span>
        <Icon name="chevronDown" className="w-3.5 h-3.5 text-text-tertiary" />
      </button>

      {open && (
        <div className="absolute top-full left-0 mt-1.5 w-64 bg-surface-1 border border-border-default
                        rounded-[var(--radius-md)] shadow-elevated z-50 animate-slide-down overflow-hidden">
          {/* Current workspace */}
          <div className="px-3 py-2.5 border-b border-border-default">
            <p className="text-[0.6875rem] font-medium text-text-tertiary uppercase tracking-wider mb-1.5">Current workspace</p>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-[var(--radius-sm)] bg-gradient-to-br from-brand-500 to-brand-700
                              flex items-center justify-center text-white text-sm font-bold shrink-0">
                {initial}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-text-primary truncate">{agency?.name || 'Workspace'}</p>
                <p className="text-[0.6875rem] text-text-tertiary capitalize">{agency?.plan_tier || 'starter'} plan</p>
              </div>
            </div>
          </div>

          {/* Other workspaces */}
          {otherWorkspaces.length > 0 ? (
            <div className="py-1.5">
              <p className="px-3 py-1 text-[0.6875rem] font-medium text-text-tertiary uppercase tracking-wider">
                Switch to
              </p>
              {otherWorkspaces.map(ws => {
                const wsInitial = ws.name?.charAt(0)?.toUpperCase() || 'W';
                return (
                  <button
                    key={ws.id}
                    onClick={() => {
                      onSwitch(ws.id);
                      setOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left
                               hover:bg-surface-2 transition-colors cursor-pointer
                               border-none bg-transparent"
                  >
                    <div className="w-7 h-7 rounded-[var(--radius-xs)] bg-surface-3
                                    flex items-center justify-center text-text-secondary text-xs font-bold shrink-0">
                      {wsInitial}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[0.8125rem] font-medium text-text-primary truncate">{ws.name}</p>
                      <p className="text-[0.6875rem] text-text-tertiary capitalize">{ws.role}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="px-3 py-3">
              <p className="text-[0.75rem] text-text-tertiary text-center py-1">
                No other workspaces
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}


/* ═══════════════════════════════════════════════════════
   TRIAL EXPIRY BANNER
   ═══════════════════════════════════════════════════════ */

function TrialBanner() {
  const [billing, setBilling] = useState(null);

  useEffect(() => {
    api.billing.current()
      .then(setBilling)
      .catch(() => {}); // Silently fail — banner just won't show
  }, []);

  if (!billing) return null;

  const isTrialing = billing.billing_status === 'trialing';
  const isPaid = billing.billing_status === 'active';

  // Hide for paid users or non-trial states
  if (isPaid || !isTrialing) return null;

  const trialEnd = billing.trial_ends_at ? new Date(billing.trial_ends_at) : null;
  const now = new Date();
  const daysLeft = trialEnd ? Math.max(0, Math.ceil((trialEnd - now) / (1000 * 60 * 60 * 24))) : null;

  if (daysLeft === null) return null;

  const urgent = daysLeft <= 3;

  const message = daysLeft === 0
    ? 'Your trial expires today — upgrade now to keep your monitors active.'
    : `${daysLeft} day${daysLeft !== 1 ? 's' : ''} left in your trial — upgrade now to keep your monitors active.`;

  return (
    <div className={`
      flex items-center gap-2 px-4 py-2.5 text-[0.8125rem] font-medium
      ${urgent
        ? 'bg-warning-muted text-warning border-b border-warning/20'
        : 'bg-brand-500/10 text-brand-300 border-b border-brand-500/20'
      }
    `}>
      <Icon name="shield" className="w-4 h-4 shrink-0" />
      <span>{message}</span>
      <Link
        to="/billing"
        className={`ml-auto shrink-0 px-3 py-1 rounded-[var(--radius-sm)] text-[0.8125rem] font-semibold
          transition-all duration-[var(--duration-fast)] no-underline
          ${urgent
            ? 'bg-warning/15 text-warning hover:bg-warning/25'
            : 'bg-brand-500/15 text-brand-400 hover:bg-brand-500/25'
          }`}
      >
        Upgrade now
      </Link>
    </div>
  );
}


/* ═══════════════════════════════════════════════════════
   NOTIFICATION BELL
   ═══════════════════════════════════════════════════════ */

const TYPE_CONFIG = {
  downtime:    { variant: 'danger',  label: 'Downtime' },
  defacement:  { variant: 'danger',  label: 'Defacement' },
  ssl_expiry:  { variant: 'warning', label: 'SSL Expiry' },
  ssl_warning: { variant: 'warning', label: 'SSL Warning' },
};

function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const ref = useRef(null);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await api.notifications.list();
      setNotifications(res.notifications || []);
      setUnreadCount(res.unread_count || 0);
    } catch {
      // Silently fail — bell just shows empty
    } finally {
      setLoading(false);
    }
  }, []);

  // Fetch on mount + poll every 60s
  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 60000);
    return () => clearInterval(interval);
  }, [fetchNotifications]);

  // Close on outside click
  useEffect(() => {
    function handleClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleOpen = async () => {
    const wasOpen = open;
    setOpen(!wasOpen);

    // Mark as read when opening
    if (!wasOpen && unreadCount > 0) {
      setUnreadCount(0);
      try {
        await api.notifications.markRead();
      } catch {
        // Non-critical — UI already updated optimistically
      }
    }
  };

  const handleClickNotification = (notification) => {
    setOpen(false);
    if (notification.domain_id) {
      navigate(`/domains/${notification.domain_id}`);
    }
  };

  function timeAgo(dateStr) {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={handleOpen}
        className="relative p-2 rounded-[var(--radius-sm)]
                   text-text-secondary hover:bg-surface-2 hover:text-text-primary
                   transition-colors cursor-pointer border-none bg-transparent"
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
      >
        <Icon name="bell" className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-danger
                           ring-2 ring-surface-0 animate-pulse" />
        )}
      </button>

      {open && (
        <div className="absolute top-full right-0 mt-1.5 w-80 bg-surface-1 border border-border-default
                        rounded-[var(--radius-md)] shadow-elevated z-50 animate-slide-down overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 border-b border-border-default flex items-center justify-between">
            <h3 className="text-[0.8125rem] font-semibold text-text-primary">Notifications</h3>
            {notifications.length > 0 && (
              <Link
                to="/incidents"
                onClick={() => setOpen(false)}
                className="text-[0.6875rem] font-medium text-brand-400 hover:text-brand-300 no-underline"
              >
                View all
              </Link>
            )}
          </div>

          {/* List */}
          <div className="max-h-[360px] overflow-y-auto">
            {loading ? (
              <div className="px-4 py-8 text-center">
                <div className="w-5 h-5 border-2 border-brand-500/30 border-t-brand-500
                                rounded-full animate-[spin_0.6s_linear_infinite] mx-auto" />
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Icon name="bell" className="w-8 h-8 text-text-tertiary mx-auto mb-2 opacity-40" />
                <p className="text-[0.8125rem] text-text-tertiary">No notifications yet</p>
                <p className="text-[0.6875rem] text-text-tertiary mt-0.5">
                  Alerts will appear here when incidents are detected.
                </p>
              </div>
            ) : (
              notifications.map((n) => {
                const cfg = TYPE_CONFIG[n.type] || { variant: 'neutral', label: n.type };
                const domainUrl = n.domain?.url
                  ? new URL(n.domain.url).hostname
                  : 'Unknown domain';

                return (
                  <button
                    key={n.id}
                    onClick={() => handleClickNotification(n)}
                    className="w-full flex items-start gap-3 px-4 py-3 text-left
                               hover:bg-surface-2 transition-colors cursor-pointer
                               border-none bg-transparent border-b border-b-white/[0.03]"
                  >
                    <div className={`mt-0.5 w-2 h-2 rounded-full shrink-0 ${
                      cfg.variant === 'danger' ? 'bg-danger' : 'bg-warning'
                    }`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[0.8125rem] font-medium text-text-primary truncate">
                          {domainUrl}
                        </span>
                        <Badge variant={cfg.variant} className="shrink-0">{cfg.label}</Badge>
                      </div>
                      {n.details?.status_code && (
                        <p className="text-[0.6875rem] text-text-tertiary mt-0.5">
                          Status {n.details.status_code}
                        </p>
                      )}
                      {n.details?.variance && (
                        <p className="text-[0.6875rem] text-text-tertiary mt-0.5">
                          {n.details.variance}% visual change
                        </p>
                      )}
                    </div>
                    <span className="text-[0.6875rem] text-text-tertiary whitespace-nowrap shrink-0 mt-0.5">
                      {timeAgo(n.created_at)}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}


/* ═══════════════════════════════════════════════════════
   SIDEBAR
   ═══════════════════════════════════════════════════════ */

function SidebarNavLink({ item, onClick }) {
  return (
    <NavLink
      to={item.path}
      end={item.path === '/admin'}
      onClick={onClick}
      className={({ isActive }) => `
        flex items-center gap-3 px-3 py-2 rounded-[var(--radius-sm)]
        text-[0.8125rem] font-medium transition-all duration-[var(--duration-fast)]
        ${isActive
          ? 'bg-brand-500/12 text-brand-400'
          : 'text-text-secondary hover:bg-surface-2 hover:text-text-primary'
        }
      `}
    >
      <Icon name={item.icon} />
      <span>{item.name}</span>
    </NavLink>
  );
}

function SidebarContent({ agency, user, isAdmin, onLogout, onNavClick }) {
  return (
    <div className="flex flex-col h-full">
      {/* Brand */}
      <div className="px-4 py-5 flex items-center gap-3">
        <div className="w-8 h-8 rounded-[var(--radius-sm)] bg-gradient-to-br from-brand-500 to-brand-700
                        flex items-center justify-center shadow-glow shrink-0">
          <Icon name="shield" className="w-4 h-4 text-white" />
        </div>
        <span className="font-display text-base font-bold tracking-tight text-text-primary">
          Sentinel<span className="text-brand-400">.</span>
        </span>
      </div>

      {/* Main nav */}
      <nav className="flex-1 px-3 space-y-0.5 overflow-y-auto">
        {mainNav.map(item => (
          <SidebarNavLink key={item.path} item={item} onClick={onNavClick} />
        ))}

        {/* Admin section */}
        {isAdmin && (
          <>
            <div className="pt-5 pb-1.5 px-3">
              <span className="text-[0.6875rem] font-semibold text-text-tertiary uppercase tracking-wider">
                Admin
              </span>
            </div>
            {adminNav.map(item => (
              <SidebarNavLink key={item.path} item={item} onClick={onNavClick} />
            ))}
          </>
        )}
      </nav>

      {/* User footer */}
      <div className="px-3 py-3 border-t border-border-default mt-auto">
        <div className="flex items-center gap-3 px-2 py-2">
          <div className="w-8 h-8 rounded-full bg-surface-3 flex items-center justify-center
                          text-xs font-semibold text-text-secondary shrink-0">
            {agency?.name?.charAt(0) || user?.email?.charAt(0)?.toUpperCase() || '?'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[0.8125rem] font-medium text-text-primary truncate">
              {agency?.name || 'Workspace'}
            </p>
            <p className="text-[0.6875rem] text-text-tertiary truncate">
              {user?.email}
            </p>
          </div>
        </div>
        <button
          onClick={onLogout}
          className="mt-1 w-full flex items-center gap-2.5 px-3 py-2 rounded-[var(--radius-sm)]
                     text-[0.8125rem] text-text-tertiary
                     hover:bg-danger-muted hover:text-danger
                     transition-all duration-[var(--duration-fast)] cursor-pointer
                     border-none bg-transparent"
        >
          <Icon name="logout" className="w-4 h-4" />
          Sign out
        </button>
      </div>
    </div>
  );
}


/* ═══════════════════════════════════════════════════════
   APP LAYOUT (exported)
   ═══════════════════════════════════════════════════════ */

export function AppLayout() {
  const { user, agency, workspaces, isAdmin, logout, switchWorkspace } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleSwitchWorkspace = async (workspaceId) => {
    await switchWorkspace(workspaceId);
    // Navigate to dashboard to trigger fresh data load
    navigate('/dashboard');
  };

  // Lock body scroll when mobile drawer is open
  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [mobileOpen]);

  return (
    <div className="flex h-screen overflow-hidden bg-surface-base">
      {/* ── Desktop Sidebar ── */}
      <aside className="hidden lg:flex flex-col w-[var(--sidebar-width)] shrink-0
                         bg-surface-0 border-r border-border-default">
        <SidebarContent
          agency={agency}
          user={user}
          isAdmin={isAdmin}
          onLogout={handleLogout}
        />
      </aside>

      {/* ── Mobile Overlay ── */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden animate-fade-in"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* ── Mobile Sidebar Drawer ── */}
      <aside
        className={`
          fixed inset-y-0 left-0 z-50 w-[var(--sidebar-width)] bg-surface-0
          border-r border-border-default
          transform transition-transform duration-300 ease-[var(--ease-out)]
          lg:hidden
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        {/* Close button */}
        <button
          onClick={() => setMobileOpen(false)}
          className="absolute top-4 right-3 p-1.5 rounded-[var(--radius-sm)]
                     text-text-tertiary hover:bg-surface-2 hover:text-text-primary
                     transition-colors cursor-pointer border-none bg-transparent"
        >
          <Icon name="x" className="w-5 h-5" />
        </button>

        <SidebarContent
          agency={agency}
          user={user}
          isAdmin={isAdmin}
          onLogout={handleLogout}
          onNavClick={() => setMobileOpen(false)}
        />
      </aside>

      {/* ── Main Area ── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Trial banner */}
        <TrialBanner />

        {/* Top header */}
        <header className="h-[var(--header-height)] shrink-0 flex items-center justify-between
                           px-4 lg:px-6 border-b border-border-default bg-surface-0/80 backdrop-blur-md">
          {/* Left: mobile hamburger + workspace switcher */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-[var(--radius-sm)]
                         text-text-secondary hover:bg-surface-2 hover:text-text-primary
                         transition-colors cursor-pointer border-none bg-transparent"
            >
              <Icon name="menu" className="w-5 h-5" />
            </button>

            <WorkspaceSwitcher agency={agency} workspaces={workspaces} onSwitch={handleSwitchWorkspace} />
          </div>

          {/* Right: notifications + avatar */}
          <div className="flex items-center gap-2">
            <NotificationBell />
            <div className="w-8 h-8 rounded-full bg-surface-2 flex items-center justify-center
                            text-xs font-semibold text-text-secondary">
              {user?.email?.charAt(0)?.toUpperCase() || '?'}
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto">
          <div className="p-4 lg:p-6 max-w-[1400px] mx-auto animate-fade-in">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

/* ── Keep backward-compatible named export ── */
export { AppLayout as Layout };
