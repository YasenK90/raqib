import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { api } from '../lib/api';
import { useLocale } from '../contexts/LocaleContext';
import { relativeTime } from '../lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusDot } from '@/components/ui/status-dot';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// NOTIFICATION BELL — restored after the dossier redesign dropped it while the
// GET /api/notifications and PUT /api/notifications/read endpoints kept working.
//
// Rebuilt on shadcn DropdownMenu rather than the original hand-rolled
// open-state + document mousedown listener: Radix already gives us outside-click,
// Escape, focus trapping and return-focus, and it matches WorkspaceSwitcher.

const TYPE_CONFIG = {
  downtime:    { variant: 'down',    labelKey: 'incidents.type.downtime',   dot: 'down' },
  defacement:  { variant: 'down',    labelKey: 'incidents.type.defacement', dot: 'down' },
  ssl_expiry:  { variant: 'warning', labelKey: 'incidents.type.sslExpiry',  dot: 'warning' },
  ssl_warning: { variant: 'warning', labelKey: 'incidents.type.sslWarning', dot: 'warning' },
  dns_change:  { variant: 'warning', labelKey: 'incidents.type.dnsChange',  dot: 'warning' },
  domain_expiry: { variant: 'warning', labelKey: 'incidents.type.domainExpiry', dot: 'warning' },
  whois_change:  { variant: 'down',    labelKey: 'incidents.type.whoisChange',   dot: 'down' },
  vulnerable_stack: { variant: 'down', labelKey: 'incidents.type.vulnerableStack', dot: 'down' },
};


// The API returns the full URL; the bell has ~200px so show the hostname only.
// Falls back to the raw value rather than throwing on an unparseable URL.
function hostnameOf(url) {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function NotificationBell() {
  const { t } = useLocale();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await api.notifications.list();
      setNotifications(res.notifications || []);
      setUnreadCount(res.unread_count || 0);
    } catch {
      // Non-critical surface: a failed poll leaves the previous list in place
      // rather than blanking the bell or raising a toast on a 60s timer.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();

    // The poll pauses while the tab is hidden — a background tab has no one
    // watching the bell, and polling every 60s for hours costs requests and
    // battery. A fresh fetch runs the moment the tab becomes visible again.
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchNotifications();
    }, 60000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchNotifications();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [fetchNotifications]);

  // Opening no longer marks everything read (per-item read state): unread
  // items render with the dot, clicking ONE marks that one. The explicit
  // mark-all button is the only bulk path.
  const handleOpenChange = (next) => {
    setOpen(next);
  };

  // One notification's read receipt — optimistic badge decrement.
  const markOneRead = async (id) => {
    setNotifications(prev => prev.map(n => (n.id === id ? { ...n, read: true } : n)));
    setUnreadCount(c => Math.max(0, c - 1));
    try {
      await api.notifications.markOneRead(id);
    } catch {
      // Ignored — the next poll reconciles.
    }
  };

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative shrink-0"
          aria-label={
            unreadCount > 0
              ? t('notifications.ariaWithCount', { n: unreadCount })
              : t('notifications.aria')
          }
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadCount > 0 && (
            <span
              data-testid="notification-unread-dot"
              className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-destructive ring-2 ring-card"
              aria-hidden="true"
            />
          )}
          {/* Screen readers: the count changes out of band (60s poll), so it is
              announced politely rather than left to focus landing on the button. */}
          <span className="sr-only" aria-live="polite">
            {unreadCount > 0
              ? t('notifications.ariaWithCount', { n: unreadCount })
              : ''}
          </span>
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-header) text-primary">
            {t('notifications.title')}
          </p>
          {notifications.length > 0 && (
            <Link
              to="/incidents"
              onClick={() => setOpen(false)}
              className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-button) text-status-info no-underline hover:text-foreground"
            >
              {t('notifications.viewAll')}
            </Link>
          )}
        </div>

        <div className="max-h-[360px] overflow-y-auto">
          {loading ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                {t('notifications.empty')}
              </p>
              <p className="mt-2 text-sm text-muted-foreground">
                {t('notifications.emptyHint')}
              </p>
            </div>
          ) : (
            <ul>
              {notifications.map((n) => {
                const cfg = TYPE_CONFIG[n.type] || { variant: 'info', labelKey: null, dot: 'info' };
                const host = hostnameOf(n.domain?.url);
                return (
                  <li key={n.id} className="border-b border-border last:border-0">
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        if (!n.read && !n._marking) {
                          markOneRead(n.id);
                        }
                        if (n.domain_id) navigate(`/domains/${n.domain_id}`);
                      }}
                      className={`flex w-full items-start gap-3 bg-transparent px-4 py-3 text-start transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2 ${n.read ? 'opacity-70' : ''}`}
                    >
                      <StatusDot status={cfg.dot} className="mt-1.5" />
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex items-center gap-2">
                          {!n.read && <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />}
                          <Badge variant={cfg.variant}>
                            {cfg.labelKey ? t(cfg.labelKey) : n.type.replace('_', ' ')}
                          </Badge>
                          <span className="font-mono text-[0.6875rem] text-muted-foreground">
                            {relativeTime(n.created_at, t)}
                          </span>
                        </div>
                        {host && (
                          <span
                            dir="ltr"
                            className="block truncate text-start font-mono text-[0.8rem] text-foreground"
                          >
                            {host}
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
