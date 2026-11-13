import React from 'react';
import { useTheme } from '../../contexts/ThemeContext';
import { useLocale } from '../../contexts/LocaleContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';

// APPEARANCE — the theme choice. Dark is the default and the product
// identity; light is the paper register. Device preference, stored locally —
// deliberately not part of the profile (see ThemeContext).
export function Appearance() {
    const { theme, setTheme } = useTheme();
    const { t } = useLocale();

    return (
        <Card>
            <CardHeader>
                <CardTitle>{t('settings.appearance.title')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
                <Label htmlFor="appearance-theme">{t('settings.appearance.theme')}</Label>
                <Select value={theme} onValueChange={setTheme}>
                    <SelectTrigger id="appearance-theme" className="w-[200px]">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="dark">{t('settings.appearance.dark')}</SelectItem>
                        <SelectItem value="light">{t('settings.appearance.light')}</SelectItem>
                    </SelectContent>
                </Select>
                <p className="text-[0.8rem] text-muted-foreground">
                    {t('settings.appearance.help')}
                </p>
            </CardContent>
        </Card>
    );
}
