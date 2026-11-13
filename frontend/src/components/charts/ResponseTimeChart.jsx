import { useLocale } from '../../contexts/LocaleContext';
import AreaTrend from './AreaTrend';

// Daily median response time (ms) from the check-outcome series. The y-axis
// starts at zero — latency has no meaningful floor, unlike the uptime band —
// and null days (no healthy checks) render as gaps via AreaTrend's guard.
export default function ResponseTimeChart({ data }) {
    const { t } = useLocale();
    const series = (data || []).filter(d => d.median != null).map(({ date, median }) => ({ date, value: median }));
    const max = Math.max(...series.map(d => d.value), 100);

    return (
        <div className="h-[200px] w-full">
            <AreaTrend
                data={series}
                height={200}
                yDomain={[0, Math.ceil(max * 1.15)]}
                formatValue={(v) => t('domains.responseMsFormat', { value: v })}
                ariaLabel={t('domains.responseTimeAria')}
            />
        </div>
    );
}
