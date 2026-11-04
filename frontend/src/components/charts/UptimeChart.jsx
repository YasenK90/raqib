import { useLocale } from '../../contexts/LocaleContext';
import AreaTrend from './AreaTrend';

// 30-day uptime trend — the [90,100] band makes small degradations visible.
// A dependency-free SVG area chart (AreaTrend) replaced the recharts
// implementation; the tooltip keeps the percent format the domain rows use.
export default function UptimeChart({ data }) {
    const { t } = useLocale();
    const series = (data || []).map(({ date, uptime }) => ({ date, value: uptime }));
    const first = series[0]?.value;
    const last = series[series.length - 1]?.value;

    return (
        <div className="h-[240px] w-full">
            <AreaTrend
                data={series}
                height={240}
                yDomain={[90, 100]}
                formatValue={(v) => t('domains.uptimePercent', { value: v })}
                ariaLabel={t('domains.uptimeTrendAria', { first, last })}
            />
        </div>
    );
}
