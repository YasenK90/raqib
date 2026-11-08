import React from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { currentWs } from '../../lib/queryClient';
import { useAuth } from '../../contexts/AuthContext';
import { useLocale } from '../../contexts/LocaleContext';
import { formatDateTime } from '../../lib/format';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

// AUDIT LOG — the workspace's change history (domains trigger + auth events),
// owner/admin only, mirroring the access discipline of the backend route.
// Read-only; pagination keeps the render bounded.

// Cataloged labels for known tables/events; unknown values render raw
// (t() has no defaultValue support — a missing key would print the key).
const TABLE_KEYS = {
    domains: 'settings.auditLog.table.domains',
    auth: 'settings.auditLog.table.auth',
    status_page_subscribers: 'settings.auditLog.table.subscribers',
};
const EVENT_KEYS = {
    login_lockout: 'settings.auditLog.event.login_lockout',
};

export function AuditLog() {
    const { membership } = useAuth();
    const { t, locale } = useLocale();
    const [page, setPage] = React.useState(1);
    const userRole = membership?.role || 'member';
    const canView = userRole === 'owner' || userRole === 'admin';

    const ws = currentWs();
    const { data, isPending, error } = useQuery({
        queryKey: ['audit-logs', ws, page],
        queryFn: () => api.auditLogs({ page, limit: 25 }),
        enabled: canView,
        placeholderData: keepPreviousData,
    });

    if (!canView) return null;

    const logs = data?.logs || [];
    const pagination = data?.pagination || { page, pages: 1, total: 0 };
    const totalPages = Math.max(1, Math.ceil(pagination.total / 25));

    return (
        <Card>
            <CardHeader><CardTitle>{t('settings.auditLog.title')}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
                {error && <p className="text-sm text-status-down">{t('settings.auditLog.loadFailed')}</p>}
                {!error && logs.length === 0 && !isPending && (
                    <p className="text-sm text-muted-foreground">{t('settings.auditLog.empty')}</p>
                )}
                {logs.map((row) => (
                    <div key={row.id} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2 last:border-0">
                        <div className="min-w-0">
                            <p className="text-sm text-foreground">
                                <span className="font-mono text-[0.75rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                                    {row.operation}
                                </span>
                                {' '}
                                {TABLE_KEYS[row.table] ? t(TABLE_KEYS[row.table]) : row.table}
                            </p>
                            {row.event?.event && (
                                <p className="mt-0.5 text-[0.8rem] text-muted-foreground">
                                    {EVENT_KEYS[row.event.event] ? t(EVENT_KEYS[row.event.event]) : row.event.event}
                                </p>
                            )}
                        </div>
                        <div className="text-end">
                            <p className="font-mono text-[0.75rem] text-muted-foreground">
                                {formatDateTime(row.changedAt, locale)}
                            </p>
                            {row.changedByEmail && (
                                <p className="text-[0.75rem] text-muted-foreground">{row.changedByEmail}</p>
                            )}
                        </div>
                    </div>
                ))}
                {totalPages > 1 && (
                    <div className="flex items-center justify-center gap-3">
                        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                            {t('common.previousPage')}
                        </Button>
                        <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                            {t('common.pageOf', { page, totalPages })}
                        </span>
                        <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                            {t('common.nextPage')}
                        </Button>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
