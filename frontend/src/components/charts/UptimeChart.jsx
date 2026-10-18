import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useLocale } from '../../contexts/LocaleContext';

function UptimeTooltip({ active, payload, label }) {
  const { t } = useLocale();
  if (!active || !payload?.length) return null;
  return (
    <div className="border border-border bg-popover px-3 py-2">
      <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-header) text-muted-foreground">
        {label}
      </p>
      <p className="font-mono text-sm text-foreground">{t('domains.uptimePercent', { value: payload[0].value })}</p>
    </div>
  );
}

export default function UptimeChart({ data }) {
  return (
    <div className="h-[240px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
          <defs>
            <linearGradient id="uptimeFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.25} />
              <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--color-border)" vertical={false} />
          <XAxis
            dataKey="date"
            tickLine={false}
            axisLine={false}
            interval="preserveStartEnd"
            tick={{ fontSize: 11, fontFamily: 'JetBrains Mono', fill: 'var(--color-muted-foreground)' }}
          />
          <YAxis
            domain={[90, 100]}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fontFamily: 'JetBrains Mono', fill: 'var(--color-muted-foreground)' }}
          />
          <Tooltip content={<UptimeTooltip />} cursor={{ stroke: 'var(--color-border)' }} />
          <Area
            type="monotone"
            dataKey="uptime"
            stroke="var(--color-chart-1)"
            strokeWidth={2}
            fill="url(#uptimeFill)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
