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

function ActivityTooltip({ active, payload, label }) {
  const { t, plural } = useLocale();
  if (!active || !payload?.length) return null;
  return (
    <div className="border border-border bg-popover px-3 py-2">
      <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-header) text-muted-foreground">
        {label}
      </p>
      <p className="font-mono text-sm text-foreground">
        {payload[0].value}{' '}
        {plural(payload[0].value, { one: t('incidents.unit.one'), other: t('incidents.unit.other') })}
      </p>
    </div>
  );
}

export default function IncidentActivityChart({ data }) {
  return (
    <div className="h-[280px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
          <defs>
            <linearGradient id="goldFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.25} />
              <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--color-border)" strokeDasharray="0" vertical={false} />
          <XAxis
            dataKey="date"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fontFamily: 'JetBrains Mono', fill: 'var(--color-muted-foreground)' }}
          />
          <YAxis
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fontFamily: 'JetBrains Mono', fill: 'var(--color-muted-foreground)' }}
          />
          <Tooltip content={<ActivityTooltip />} cursor={{ stroke: 'var(--color-border)' }} />
          <Area
            type="monotone"
            dataKey="count"
            stroke="var(--color-chart-1)"
            strokeWidth={2}
            fill="url(#goldFill)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
