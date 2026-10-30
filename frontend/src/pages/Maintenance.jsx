import React, { useEffect, useState, useCallback } from 'react';
import { CalendarClock, Plus, Trash2, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { useLocale } from '../contexts/LocaleContext';
import { formatDateTime } from '../lib/format';
import { useAuth } from '../contexts/AuthContext';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { DossierRow } from '@/components/ui/dossier-grid';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';

// A window is the operator saying "I am changing this on purpose", which is why
// the policy layer lets it outrank even a critical alert. That makes creating one
// a privileged act — the API gates mutation to owner/admin, and so does this page.

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

const EMPTY_FORM = {
  scope: 'workspace',
  domain_id: '',
  recurrence: 'once',
  starts_at: '',
  ends_at: '',
  start_time: '02:00',
  end_time: '04:00',
  days_of_week: [],
  timezone: 'Asia/Dubai',
  reason: '',
};

/** `2026-08-20T18:00:00.000Z` to the `datetime-local` shape, in local time. */
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const Maintenance = () => {
  const { t, locale } = useLocale();
  const { membership } = useAuth();
  const canManage = ['owner', 'admin'].includes(membership?.role);

  const [windows, setWindows] = useState([]);
  const [domains, setDomains] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);

  const fetchAll = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [windowRes, domainRes] = await Promise.all([
        api.maintenance.list(),
        api.domains.list({ limit: 100 }),
      ]);
      setWindows(windowRes.windows || []);
      setDomains(domainRes.domains || []);
    } catch {
      console.error('Failed to load maintenance windows');
      setError(t('maintenance.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setDialogOpen(true);
  }

  function openEdit(win) {
    setEditing(win);
    setForm({
      scope: win.domain_id ? 'domain' : 'workspace',
      domain_id: win.domain_id || '',
      recurrence: win.recurrence,
      starts_at: toLocalInput(win.starts_at),
      ends_at: toLocalInput(win.ends_at),
      start_time: (win.start_time || '02:00').slice(0, 5),
      end_time: (win.end_time || '04:00').slice(0, 5),
      days_of_week: win.days_of_week || [],
      timezone: win.timezone || 'Asia/Dubai',
      reason: win.reason || '',
    });
    setFormError(null);
    setDialogOpen(true);
  }

  /** Send only the fields the chosen recurrence actually uses. */
  function buildPayload() {
    const payload = {
      recurrence: form.recurrence,
      timezone: form.timezone,
      reason: form.reason || null,
      domain_id: form.scope === 'domain' ? form.domain_id || null : null,
    };

    if (form.recurrence === 'once') {
      payload.starts_at = new Date(form.starts_at).toISOString();
      payload.ends_at = new Date(form.ends_at).toISOString();
    } else {
      payload.start_time = form.start_time;
      payload.end_time = form.end_time;
      if (form.recurrence === 'weekly') payload.days_of_week = form.days_of_week;
    }

    return payload;
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const payload = buildPayload();
      if (editing) await api.maintenance.update(editing.id, payload);
      else await api.maintenance.create(payload);
      toast.success(t('maintenance.saved'));
      setDialogOpen(false);
      await fetchAll();
    } catch (err) {
      // The API returns precise prose about which field was wrong; surfacing it
      // beats a generic failure the operator has to guess at.
      setFormError(err.message || t('maintenance.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(win) {
    if (!window.confirm(t('maintenance.confirmDelete'))) return;
    try {
      await api.maintenance.remove(win.id);
      toast.success(t('maintenance.deleted'));
      await fetchAll();
    } catch {
      toast.error(t('maintenance.deleteFailed'));
    }
  }

  function toggleDay(day) {
    setForm((f) => ({
      ...f,
      days_of_week: f.days_of_week.includes(day)
        ? f.days_of_week.filter((d) => d !== day)
        : [...f.days_of_week, day].sort(),
    }));
  }

  const domainUrl = (id) => domains.find((d) => d.id === id)?.url || id;

  function describe(win) {
    if (win.recurrence === 'once') {
      return `${formatDateTime(win.starts_at, locale)} → ${formatDateTime(win.ends_at, locale)}`;
    }
    const range = `${(win.start_time || '').slice(0, 5)}–${(win.end_time || '').slice(0, 5)}`;
    const days = win.recurrence === 'weekly'
      ? (win.days_of_week || []).map((d) => t(`maintenance.day.${d}`)).join(' ')
      : t('maintenance.recurrence.daily');
    return `${days} · ${range} ${win.timezone}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={t('maintenance.kicker')}
        title={t('maintenance.title')}
        sub={t('maintenance.subtitle')}
        action={canManage ? (
          <Button onClick={openCreate}>
            <Plus size={14} aria-hidden="true" />
            {t('maintenance.add')}
          </Button>
        ) : null}
      />

      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : windows.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title={t('maintenance.empty')}
          message={t('maintenance.emptyHint')}
          actionLabel={canManage ? t('maintenance.add') : undefined}
          onAction={canManage ? openCreate : undefined}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="divide-y divide-border">
              {windows.map((win) => (
                <DossierRow key={win.id} className="flex flex-wrap items-center gap-4 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={win.is_active ? 'warning' : 'pending'}>
                        {t(win.is_active ? 'maintenance.active' : 'maintenance.inactive')}
                      </Badge>
                      <Badge variant="secondary">
                        {t(`maintenance.recurrence.${win.recurrence}`)}
                      </Badge>
                      <span className="text-sm text-foreground">
                        {win.domain_id
                          ? <span dir="ltr" className="font-mono text-[0.8rem]">{domainUrl(win.domain_id)}</span>
                          : t('maintenance.scope.workspace')}
                      </span>
                    </div>
                    <p dir="ltr" className="text-start font-mono text-[0.75rem] text-muted-foreground">
                      {describe(win)}
                    </p>
                    {win.reason && <p className="text-sm text-muted-foreground">{win.reason}</p>}
                  </div>

                  {canManage && (
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => openEdit(win)}
                        aria-label={t('maintenance.edit')}>
                        <Pencil size={14} aria-hidden="true" />
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handleDelete(win)}
                        aria-label={t('common.delete')}>
                        <Trash2 size={14} aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </DossierRow>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t(editing ? 'maintenance.edit' : 'maintenance.add')}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="mw-scope">{t('maintenance.scope')}</Label>
              <Select value={form.scope} onValueChange={(v) => setForm({ ...form, scope: v })}>
                <SelectTrigger id="mw-scope"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="workspace">{t('maintenance.scope.workspace')}</SelectItem>
                  <SelectItem value="domain">{t('maintenance.scope.domain')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {form.scope === 'domain' && (
              <div className="space-y-2">
                <Label htmlFor="mw-domain">{t('domains.title')}</Label>
                <Select value={form.domain_id} onValueChange={(v) => setForm({ ...form, domain_id: v })}>
                  <SelectTrigger id="mw-domain"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {domains.map((d) => (
                      <SelectItem key={d.id} value={d.id}>{d.url}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="mw-recurrence">{t('maintenance.recurrence')}</Label>
              <Select value={form.recurrence} onValueChange={(v) => setForm({ ...form, recurrence: v })}>
                <SelectTrigger id="mw-recurrence"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="once">{t('maintenance.recurrence.once')}</SelectItem>
                  <SelectItem value="daily">{t('maintenance.recurrence.daily')}</SelectItem>
                  <SelectItem value="weekly">{t('maintenance.recurrence.weekly')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {form.recurrence === 'once' ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="mw-starts">{t('maintenance.starts')}</Label>
                  <Input id="mw-starts" type="datetime-local" required
                    value={form.starts_at}
                    onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="mw-ends">{t('maintenance.ends')}</Label>
                  <Input id="mw-ends" type="datetime-local" required
                    value={form.ends_at}
                    onChange={(e) => setForm({ ...form, ends_at: e.target.value })} />
                </div>
              </div>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="mw-start-time">{t('maintenance.startTime')}</Label>
                    <Input id="mw-start-time" type="time" required
                      value={form.start_time}
                      onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="mw-end-time">{t('maintenance.endTime')}</Label>
                    <Input id="mw-end-time" type="time" required
                      value={form.end_time}
                      onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
                  </div>
                </div>

                {/* A range ending before it starts is legal — it crosses midnight —
                    so say so rather than letting it look like a mistake. */}
                {form.start_time > form.end_time && (
                  <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                    {t('maintenance.crossesMidnight')}
                  </p>
                )}

                {form.recurrence === 'weekly' && (
                  <fieldset className="space-y-2">
                    <legend className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                      {t('maintenance.weekdays')}
                    </legend>
                    <div className="flex flex-wrap gap-2">
                      {WEEKDAYS.map((day) => (
                        <Button key={day} type="button" size="sm"
                          variant={form.days_of_week.includes(day) ? 'default' : 'outline'}
                          aria-pressed={form.days_of_week.includes(day)}
                          onClick={() => toggleDay(day)}>
                          {t(`maintenance.day.${day}`)}
                        </Button>
                      ))}
                    </div>
                  </fieldset>
                )}
              </>
            )}

            <div className="space-y-2">
              <Label htmlFor="mw-tz">{t('maintenance.timezone')}</Label>
              <Input id="mw-tz" value={form.timezone} dir="ltr"
                onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
              <p className="text-[0.8rem] text-muted-foreground">{t('maintenance.timezoneHelp')}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="mw-reason">{t('maintenance.reason')}</Label>
              <Input id="mw-reason" value={form.reason}
                placeholder={t('maintenance.reasonPlaceholder')}
                onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </div>

            {formError && (
              <Alert variant="destructive"><AlertDescription>{formError}</AlertDescription></Alert>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
