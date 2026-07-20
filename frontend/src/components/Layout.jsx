import React, { useState, useRef, useEffect } from 'react';
import { NavLink, Link, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';

const icons = {
  dashboard:     'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
  domains:       'M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9',
  incidents:     'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
  clients:       'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
  team:          'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z',
  billing:       'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z',
  settings:      'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z',
  adminOverview: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z',
  adminAgencies: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4',
  adminDomains:  'M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  adminIncidents:'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
  chevronDown:   'M19 9l-7 7-7-7',
  logout:        'M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1',
  menu:          'M4 6h16M4 12h16M4 18h16',
  x:             'M6 18L18 6M6 6l12 12',
  shield:        'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z',
};

function Icon({ name, size = 16 }) {
  return (
    <svg style={{ width: size, height: size, flexShrink: 0 }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d={icons[name]} />
    </svg>
  );
}

const mainNav = [
  { name: 'Dashboard', path: '/dashboard', icon: 'dashboard' },
  { name: 'Domains',   path: '/domains',   icon: 'domains'   },
  { name: 'Incidents', path: '/incidents', icon: 'incidents' },
  { name: 'Clients',   path: '/clients',   icon: 'clients'   },
  { name: 'Team',      path: '/team',      icon: 'team'      },
  { name: 'Billing',   path: '/billing',   icon: 'billing'   },
  { name: 'Settings',  path: '/settings',  icon: 'settings'  },
];

const adminNav = [
  { name: 'Overview',      path: '/admin',           icon: 'adminOverview'  },
  { name: 'Workspaces',    path: '/admin/agencies',  icon: 'adminAgencies'  },
  { name: 'All Domains',   path: '/admin/domains',   icon: 'adminDomains'   },
  { name: 'All Incidents', path: '/admin/incidents', icon: 'adminIncidents' },
];

function WorkspaceSwitcher({ agency, workspaces, onSwitch }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  const initial = agency?.name?.charAt(0)?.toUpperCase() || 'W';
  const others = workspaces.filter(w => w.id !== agency?.id);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(v => !v)}
        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 8px', borderRadius: 'var(--radius-sm)', background: 'transparent', border: '1px solid transparent', cursor: 'pointer', color: 'var(--color-text-primary)', width: '100%', transition: 'background var(--duration-fast) ease' }}
        onMouseEnter={e => { e.currentTarget.style.background = 'var(--color-surface-2)'; e.currentTarget.style.borderColor = 'var(--color-border-default)'; }}
        onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.borderColor = 'transparent'; }}
      >
        <div style={{ width: 22, height: 22, borderRadius: 3, background: 'var(--color-brand-600)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: '#fff', flexShrink: 0 }}>{initial}</div>
        <span style={{ fontSize: '0.8125rem', fontWeight: 500, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>{agency?.name || 'Workspace'}</span>
        <Icon name='chevronDown' size={12} />
      </button>
      {open && (
        <div className='animate-slide-down' style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, background: 'var(--color-surface-1)', border: '1px solid var(--color-border-default)', borderRadius: 'var(--radius-md)', boxShadow: 'var(--shadow-elevated)', zIndex: 200, overflow: 'hidden' }}>
          <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--color-border-default)' }}>
            <p style={{ fontSize: 10, fontWeight: 600, color: 'var(--color-text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>Current workspace</p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 28, height: 28, borderRadius: 4, background: 'var(--color-brand-600)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: '#fff', flexShrink: 0 }}>{initial}</div>
              <div style={{ minWidth: 0 }}>
                <p style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--color-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{agency?.name}</p>
                <p style={{ fontSize: '0.6875rem', color: 'var(--color-text-tertiary)', textTransform: 'capitalize' }}>{agency?.plan_tier || 'starter'} plan</p>
              </div>
            </div>
          </div>
          {others.length > 0 && (
            <div style={{ padding: '4px 0' }}>
              {others.map(ws => (
                <button key={ws.id} onClick={() => { onSwitch(ws.id); setOpen(false); }}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 14px', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-text-primary)', textAlign: 'left' }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--color-surface-2)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <div style={{ width: 24, height: 24, borderRadius: 3, background: 'var(--color-surface-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: 'var(--color-text-secondary)', flexShrink: 0 }}>{ws.name?.charAt(0)?.toUpperCase()}</div>
                  <span style={{ fontSize: '0.8125rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ws.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TrialBanner() {
  const [billing, setBilling] = useState(null);
  useEffect(() => { api.billing.current().then(setBilling).catch(() => {}); }, []);
  if (!billing || billing.billing_status !== 'trialing') return null;
  const trialEnd = billing.trial_ends_at ? new Date(billing.trial_ends_at) : null;
  // eslint-disable-next-line react-hooks/purity -- computing days remaining at render is intentional
  const daysLeft = trialEnd ? Math.max(0, Math.ceil((trialEnd - Date.now()) / 86400000)) : null;
  if (daysLeft === null) return null;
  const urgent = daysLeft <= 3;
  const msg = daysLeft === 0 ? 'Trial expires today' : daysLeft + ' day' + (daysLeft !== 1 ? 's' : '') + ' left in trial';
  return (
    <div style={{ padding: '8px 20px', background: urgent ? 'rgba(240,92,92,0.08)' : 'rgba(245,166,35,0.08)', borderBottom: urgent ? '1px solid rgba(240,92,92,0.18)' : '1px solid rgba(245,166,35,0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, fontSize: '0.8125rem', color: urgent ? 'var(--color-danger)' : 'var(--color-warning)', flexShrink: 0 }}>
      <span>{msg} — upgrade to keep monitoring your sites.</span>
      <Link to='/billing' style={{ fontWeight: 600, color: urgent ? 'var(--color-danger)' : 'var(--color-warning)', textDecoration: 'underline', textUnderlineOffset: 2 }}>Upgrade now</Link>
    </div>
  );
}

function NavItem({ item, onClick }) {
  return (
    <NavLink
      to={item.path}
      end={item.path === '/admin'}
      onClick={onClick}
      style={({ isActive }) => ({
        display: 'flex', alignItems: 'center', gap: 9,
        padding: '7px 10px', borderRadius: 'var(--radius-sm)',
        fontSize: '0.8125rem', fontWeight: isActive ? 500 : 400,
        color: isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
        background: isActive ? 'var(--color-surface-2)' : 'transparent',
        textDecoration: 'none',
        transition: 'background var(--duration-fast) ease, color var(--duration-fast) ease',
        position: 'relative',
      })}
      className={({ isActive }) => isActive ? 'nav-active-accent' : ''}
    >
      {() => (
        <>
          <Icon name={item.icon} size={15} />
          {item.name}
        </>
      )}
    </NavLink>
  );
}

function Sidebar({ onClose }) {
  const { agency, workspaces, isAdmin, logout, switchWorkspace } = useAuth();
  const navigate = useNavigate();
  const handleLogout = async () => { await logout(); navigate('/login'); };

  return (
    <div style={{ width: 'var(--sidebar-width)', background: 'var(--color-surface-0)', borderRight: '1px solid var(--color-border-default)', display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', flexShrink: 0 }}>

      {/* Logo */}
      <div style={{ padding: '14px 12px 10px', borderBottom: '1px solid var(--color-border-default)', flexShrink: 0 }}>
        <Link to='/dashboard' onClick={onClose} style={{ display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none' }}>
          <div style={{ width: 28, height: 28, borderRadius: 'var(--radius-sm)', background: 'var(--color-brand-600)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <svg style={{ width: 14, height: 14 }} fill='none' stroke='white' viewBox='0 0 24 24'>
              <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='2' d={icons.shield} />
            </svg>
          </div>
          <span style={{ fontFamily: 'var(--font-display)', fontSize: '0.9375rem', fontWeight: 700, color: 'var(--color-text-primary)', letterSpacing: '-0.01em' }}>Sentinel</span>
        </Link>
      </div>

      {/* Workspace switcher */}
      <div style={{ padding: '10px 10px 4px', flexShrink: 0 }}>
        <WorkspaceSwitcher agency={agency} workspaces={workspaces || []} onSwitch={switchWorkspace} />
      </div>

      {/* Main nav */}
      <nav style={{ flex: 1, overflowY: 'auto', padding: '4px 10px 8px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {mainNav.map(item => (
            <NavItem key={item.path} item={item} onClick={onClose} />
          ))}
        </div>

        {/* Admin section */}
        {isAdmin && (
          <div style={{ marginTop: 20 }}>
            <p style={{ fontSize: '0.625rem', fontWeight: 600, color: 'var(--color-text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.1em', padding: '0 10px', marginBottom: 4 }}>Admin</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              {adminNav.map(item => (
                <NavItem key={item.path} item={item} onClick={onClose} />
              ))}
            </div>
          </div>
        )}
      </nav>

      {/* Logout */}
      <div style={{ padding: '8px 10px', borderTop: '1px solid var(--color-border-default)', flexShrink: 0 }}>
        <button
          onClick={handleLogout}
          style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '7px 10px', borderRadius: 'var(--radius-sm)', width: '100%', background: 'transparent', border: 'none', cursor: 'pointer', fontSize: '0.8125rem', color: 'var(--color-text-secondary)', transition: 'background var(--duration-fast) ease, color var(--duration-fast) ease', fontFamily: 'var(--font-body)' }}
          onMouseEnter={e => { e.currentTarget.style.background = 'var(--color-surface-2)'; e.currentTarget.style.color = 'var(--color-text-primary)'; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--color-text-secondary)'; }}
        >
          <Icon name='logout' size={15} />
          Sign out
        </button>
      </div>
    </div>
  );
}

export function Layout() {
  const { user } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: 'var(--color-surface-base)' }}>

      {/* Desktop sidebar */}
      <div style={{ display: 'none' }} className='lg-sidebar'>
        <Sidebar onClose={() => {}} />
      </div>

      {/* Desktop sidebar visible on lg+ */}
      <style>{`
        @media (min-width: 1024px) {
          .lg-sidebar { display: flex !important; }
          .mobile-header { display: none !important; }
        }
        @media (max-width: 1023px) {
          .lg-sidebar { display: none !important; }
        }
      `}</style>

      {/* Mobile sidebar overlay */}
      {mobileOpen && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex' }}
          className='animate-fade-in'
        >
          <div
            style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}
            onClick={() => setMobileOpen(false)}
          />
          <div style={{ position: 'relative', zIndex: 1, display: 'flex', height: '100%' }} className='animate-slide-in-left'>
            <Sidebar onClose={() => setMobileOpen(false)} />
          </div>
        </div>
      )}

      {/* Main content area */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>

        {/* Mobile header */}
        <div
          className='mobile-header'
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0 16px', height: 'var(--header-height)', borderBottom: '1px solid var(--color-border-default)', background: 'var(--color-surface-0)', flexShrink: 0 }}
        >
          <button
            onClick={() => setMobileOpen(true)}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 'var(--radius-sm)', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)', transition: 'background var(--duration-fast) ease' }}
            onMouseEnter={e => e.currentTarget.style.background = 'var(--color-surface-2)'}
            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            aria-label='Open menu'
          >
            <Icon name='menu' size={18} />
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
            <div style={{ width: 22, height: 22, borderRadius: 'var(--radius-xs)', background: 'var(--color-brand-600)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg style={{ width: 11, height: 11 }} fill='none' stroke='white' viewBox='0 0 24 24'>
                <path strokeLinecap='round' strokeLinejoin='round' strokeWidth='2' d={icons.shield} />
              </svg>
            </div>
            <span style={{ fontFamily: 'var(--font-display)', fontSize: '0.875rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>Sentinel</span>
          </div>
          {user && (
            <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'var(--color-brand-600)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: '#fff', flexShrink: 0 }}>
              {user.email?.charAt(0)?.toUpperCase() || '?'}
            </div>
          )}
        </div>

        {/* Trial banner */}
        <TrialBanner />

        {/* Page content */}
        <main
          style={{ flex: 1, overflowY: 'auto', padding: '24px 28px' }}
          id='main-content'
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
