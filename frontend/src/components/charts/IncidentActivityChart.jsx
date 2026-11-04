import { useLocale } from '../../contexts/LocaleContext';
import AreaTrend from './AreaTrend';

// Daily incident counts. Dependency-free SVG (AreaTrend) replaced recharts;
// the tooltip keeps the pluralised "N incidents" line, Y ticks stay integers.
export default function IncidentActivityChart({ data }) {
    const { t, plural } = useLocale();
    const series = (data || []).map(({ date, count }) => ({ date, value: count }));
    const total = series.reduce((sum, d) => sum + d.value, 0);

    return (
        <div className="h-[280px] w-full">
            <AreaTrend
                data={series}
                height={280}
                integers
                yDomain={[0, Math.max(4, Math.ceil(Math.max(...series.map((d) => d.value)) * 1.15))]}
                formatValue={(v) => `${v} ${plural(v, { one: t('incidents.unit.one'), other: t('incidents.unit.other') })}`}
                ariaLabel={t('dashboard.incidentActivityTotal', { total })}
            />
        </div>
    );
}
