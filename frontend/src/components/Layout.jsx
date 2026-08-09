import { useEffect, useState } from 'react';
import { NavLink, Link, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Globe,
  AlertTriangle,
  FolderTree,
  CreditCard,
  Settings as SettingsIcon,
  Shield,
  Building2,
  LogOut,
  Menu,
  ChevronDown,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLocale } from '../contexts/LocaleContext';
import { api } from '../lib/api';
import { cn } from '@/lib/utils';
import { Kicker } from '@/components/ui/kicker';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';

// DOSSIER LAYOUT (CLAUDE.md v2.2 — Acceptance Criteria → Layout):
// bg-card sidebar, 1px border-r, mono uppercase nav (11px floor), gold left rule
// on active, kicker group labels, mono wordmark + italic serif tagline (BT6 nav),
// DropdownMenu workspace switcher, Sheet mobile sidebar + blur topbar.

// `key` is a translation key resolved at render time — this array is at module
// scope so it cannot call useLocale() itself. `name` stays as the fallback for
// entries not yet translated (spec #3 adds the rest).
const mainNav = [
  { name: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { name: 'Domains',   path: '/domains',   icon: Globe },
  { name: 'Incidents', path: '/incidents', icon: AlertTriangle },
  { name: 'Groups',    path: '/groups',    icon: FolderTree, key: 'nav.groups' },
  { name: 'Team',      path: '/team',      icon: UserPlus },
  { name: 'Billing',   path: '/billing',   icon: CreditCard },
  { name: 'Settings',  path: '/settings',  icon: SettingsIcon },
];

const adminNav = [
  { name: 'Overview',      path: '/admin',           icon: Shield },
  { name: 'Workspaces',    path: '/admin/workspaces',  icon: Building2 },
  { name: 'All Domains',   path: '/admin/domains',   icon: Globe },
  { name: 'All Incidents', path: '/admin/incidents', icon: AlertTriangle },
];

function BrandBlock() {
  return (
    <Link to="/dashboard" className="flex items-center gap-3 px-1 no-underline">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-primary/60 bg-primary/10">
        <Shield className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-kicker) text-foreground">
          Sentinel
        </p>
        <p className="truncate font-display text-sm italic leading-tight text-muted-foreground">
          The defacement watch
        </p>
      </div>
    </Link>
  );
}

function WorkspaceSwitcher({ workspace, workspaces, onSwitch }) {
  const initial = workspace?.name?.charAt(0)?.toUpperCase() || 'W';
  const others = (workspaces || []).filter((w) => w.id !== workspace?.id);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex w-full items-center gap-2 rounded-[2px] border border-transparent px-2 py-1.5 text-start transition-colors hover:border-border hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] bg-primary font-mono text-[0.6875rem] font-bold text-primary-foreground">
            {initial}
          </div>
          <span className="flex-1 truncate font-mono text-[0.6875rem] font-medium uppercase tracking-(--tracking-button) text-foreground">
            {workspace?.name || 'Workspace'}
          </span>
          <ChevronDown className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel className="font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-header) text-muted-foreground">
          Current workspace
        </DropdownMenuLabel>
        <div className="flex items-center gap-2 px-2 py-1.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] bg-primary font-mono text-[0.6875rem] font-bold text-primary-foreground">
            {initial}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{workspace?.name}</p>
            <p className="font-mono text-[0.6875rem] capitalize text-muted-foreground">
              {workspace?.plan_tier || 'starter'} plan
            </p>
          </div>
        </div>
        {others.length > 0 && (
          <>
            <DropdownMenuSeparator />
            {others.map((ws) => (
              <DropdownMenuItem key={ws.id} onSelect={() => onSwitch(ws.id)} className="gap-2">
                <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[2px] bg-muted font-mono text-[0.6875rem] font-bold text-muted-foreground">
                  {ws.name?.charAt(0)?.toUpperCase()}
                </div>
                <span className="truncate">{ws.name}</span>
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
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
  const msg = daysLeft === 0 ? 'Trial expires today' : `Trial — ${daysLeft} day${daysLeft !== 1 ? 's' : ''} left`;
  return (
    <Alert variant={urgent ? 'destructive' : 'warning'} className="rounded-none border-x-0 border-t-0">
      <AlertTitle>{urgent ? 'Critical' : 'Notice'}</AlertTitle>
      <AlertDescription>
        {msg} — upgrade to keep monitoring your sites.{' '}
        <Link to="/billing" className="font-medium text-foreground underline underline-offset-2">
          Upgrade now
        </Link>
      </AlertDescription>
    </Alert>
  );
}

function NavItem({ item, onClick }) {
  const ItemIcon = item.icon;
  const { t } = useLocale();
  return (
    <NavLink
      to={item.path}
      end={item.path === '/admin'}
      onClick={onClick}
      className={({ isActive }) =>
        cn(
          'relative flex items-center gap-3 rounded-[2px] px-3 py-2 font-mono text-[0.6875rem] font-medium uppercase tracking-(--tracking-button) no-underline transition-colors',
          isActive
            ? 'text-primary before:absolute before:inset-y-1 before:start-0 before:w-[2px] before:bg-primary'
            : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
        )
      }
    >
      <ItemIcon size={16} aria-hidden="true" />
      {item.key ? t(item.key) : item.name}
    </NavLink>
  );
}

function Sidebar({ onClose }) {
  const { workspace, workspaces, isAdmin, logout, switchWorkspace } = useAuth();
  const navigate = useNavigate();
  const handleLogout = async () => { await logout(); navigate('/login'); };

  return (
    <div className="flex h-full w-64 shrink-0 flex-col overflow-hidden border-r border-border bg-card">
      {/* Brand */}
      <div className="shrink-0 border-b border-border px-4 py-4">
        <BrandBlock />
      </div>

      {/* Workspace switcher */}
      <div className="shrink-0 px-3 pb-2 pt-3">
        <WorkspaceSwitcher workspace={workspace} workspaces={workspaces} onSwitch={switchWorkspace} />
      </div>

      {/* Main nav */}
      <nav className="flex-1 overflow-y-auto px-3 pb-3">
        <Kicker className="mb-2 px-1">Monitor</Kicker>
        <div className="flex flex-col gap-0.5">
          {mainNav.map((item) => (
            <NavItem key={item.path} item={item} onClick={onClose} />
          ))}
        </div>

        {isAdmin && (
          <div className="mt-6">
            <Kicker className="mb-2 px-1">Admin</Kicker>
            <div className="flex flex-col gap-0.5">
              {adminNav.map((item) => (
                <NavItem key={item.path} item={item} onClick={onClose} />
              ))}
            </div>
          </div>
        )}
      </nav>

      {/* Logout */}
      <div className="shrink-0 border-t border-border p-3">
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-3 rounded-[2px] bg-transparent px-3 py-2 font-mono text-[0.6875rem] font-medium uppercase tracking-(--tracking-button) text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <LogOut size={16} aria-hidden="true" />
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
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Desktop sidebar */}
      <div className="hidden lg:flex">
        <Sidebar onClose={() => {}} />
      </div>

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Mobile topbar — BT6 nav.sc: blur + saturate over near-opaque bg, 1px rule */}
        <div className="sticky top-0 z-40 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-xl backdrop-saturate-[1.2] lg:hidden">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Open menu">
                <Menu className="h-4 w-4" aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 p-0">
              <Sidebar onClose={() => setMobileOpen(false)} />
            </SheetContent>
          </Sheet>
          <div className="flex-1">
            <BrandBlock />
          </div>
          {user && (
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] bg-primary font-mono text-[0.6875rem] font-bold text-primary-foreground">
              {user.email?.charAt(0)?.toUpperCase() || '?'}
            </div>
          )}
        </div>

        {/* Trial banner */}
        <TrialBanner />

        {/* Page content */}
        <main className="flex-1 overflow-y-auto px-7 py-6" id="main-content">
          <Outlet />
        </main>
      </div>

      {/* Dossier toast host (sonner — styled in ui/sonner.jsx) */}
      <Toaster position="bottom-right" />
    </div>
  );
}
