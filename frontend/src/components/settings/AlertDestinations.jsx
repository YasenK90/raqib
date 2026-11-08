import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useLocale } from '../../contexts/LocaleContext';
import { useAuth } from '../../contexts/AuthContext';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

// ALERT DESTINATIONS — where the Slack and Telegram channels deliver. The
// channel toggles decide *whether* these fire; this card decides *where*.
// Both follow the whatsapp_number pattern: the workspace carries its target,
// credentials stay env-global (the Telegram bot is the product's; Slack's
// incoming-webhook URL is its own credential).
//
// Empty value = destination not configured = the dispatcher records
// no_channel_configured rather than sending. Nothing here is required.

export function AlertDestinations() {
    const { t } = useLocale();
    const { workspace, refreshProfile } = useAuth();

    const [slackWebhookUrl, setSlackWebhookUrl] = useState('');
    const [telegramChatId, setTelegramChatId] = useState('');
    const [webhookUrl, setWebhookUrl] = useState('');
    const [webhookSecret, setWebhookSecret] = useState(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        setSlackWebhookUrl(workspace?.slack_webhook_url || '');
        setTelegramChatId(workspace?.telegram_chat_id || '');
        setWebhookUrl(workspace?.webhook_url || '');
    }, [workspace]);

    async function handleSave(e) {
        e.preventDefault();
        setSaving(true);
        try {
            const res = await api.auth.updateWorkspace({
                // Empty string means "clear" — explicit, not a half value.
                slack_webhook_url: slackWebhookUrl.trim() || null,
                telegram_chat_id: telegramChatId.trim() || null,
                webhook_url: webhookUrl.trim() || null,
            });
            // A webhook URL set/change rotates the signing secret — surface it
            // once, like the API-key raw value at creation.
            if (res.workspace?.webhook_secret_rotated) {
                setWebhookSecret(res.workspace.webhook_secret_rotated);
            }
            toast.success(t('alerts.destinations.saved'));
            await refreshProfile();
        } catch (err) {
            toast.error(err.message || t('alerts.saveFailed'));
        } finally {
            setSaving(false);
        }
    }

    return (
        <Card>
            <form onSubmit={handleSave}>
                <CardHeader>
                    <CardTitle>{t('alerts.destinations.title')}</CardTitle>
                </CardHeader>

                <CardContent className="space-y-6">
                    <p className="max-w-[600px] text-[0.9rem] leading-relaxed text-muted-foreground">
                        {t('alerts.destinations.subtitle')}
                    </p>

                    <div className="space-y-2">
                        <Label htmlFor="dest-slack">{t('alerts.destinations.slack')}</Label>
                        <Input
                            id="dest-slack"
                            dir="ltr"
                            className="font-mono text-[0.8rem]"
                            placeholder="https://hooks.slack.com/services/…"
                            value={slackWebhookUrl}
                            onChange={(e) => setSlackWebhookUrl(e.target.value)}
                            autoComplete="off"
                        />
                        <p className="text-[0.8rem] text-muted-foreground">
                            {t('alerts.destinations.slackHelp')}
                        </p>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="dest-webhook">{t('alerts.destinations.webhook')}</Label>
                        <Input
                            id="dest-webhook"
                            dir="ltr"
                            className="font-mono text-[0.8rem]"
                            placeholder="https://hooks.yourapp.com/sentinel"
                            value={webhookUrl}
                            onChange={(e) => setWebhookUrl(e.target.value)}
                            autoComplete="off"
                        />
                        <p className="text-[0.8rem] text-muted-foreground">
                            {t('alerts.destinations.webhookHelp')}
                        </p>
                        {webhookSecret && (
                            <div className="border border-status-warning bg-status-warning/10 p-3">
                                <p className="text-[0.8rem] text-foreground">{t('alerts.destinations.webhookSecretHelp')}</p>
                                <code dir="ltr" className="mt-2 block overflow-x-auto bg-background px-2 py-1 font-mono text-[0.75rem] text-foreground">
                                    {webhookSecret}
                                </code>
                            </div>
                        )}
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="dest-telegram">{t('alerts.destinations.telegram')}</Label>
                        <Input
                            id="dest-telegram"
                            dir="ltr"
                            className="w-[240px] font-mono text-[0.8rem]"
                            placeholder="-1001234567890"
                            value={telegramChatId}
                            onChange={(e) => setTelegramChatId(e.target.value)}
                            autoComplete="off"
                        />
                        <p className="text-[0.8rem] text-muted-foreground">
                            {t('alerts.destinations.telegramHelp')}
                        </p>
                    </div>
                </CardContent>

                <CardFooter>
                    <Button type="submit" disabled={saving}>
                        {saving ? t('common.saving') : t('common.saveChanges')}
                    </Button>
                </CardFooter>
            </form>
        </Card>
    );
}
