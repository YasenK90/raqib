import { useState } from 'react';

// ── AreaTrend — a dependency-free area chart ────────────────────────────────
// Replaces the recharts AreaChart pair. The data is small and regular (7/14/30
// daily points), so a hand-rolled SVG path is a few hundred bytes instead of
// the ~300 KB chart library it removes from the bundle — and it keeps the
// whole render inside React's tree, under the CSP, with no measurement loop.
//
// Features kept from the recharts version: gradient fill, sparse date ticks,
// a hover tooltip positioned over the hovered point, integer/percent Y
// formatting. dir="ltr" throughout: chart time axes read left→right in both
// locales (the public UptimeBars does the same).
//
// Props:
//   data        [{ date: string, value: number }]
//   height      px height of the plot (default 240)
//   yDomain     [min, max] — omitted: derived from the data with headroom
//   integers    round Y ticks to whole numbers (incident counts)
//   formatValue (value) => string for the tooltip line
//   ariaLabel   accessible summary for the whole chart

const PAD = { top: 10, right: 8, bottom: 22, left: 34 };

function niceTicks(min, max, integers) {
    // Three labelled ticks; for the fixed uptime band they are the band ends
    // plus the midpoint, for counts they are 0/mid/max.
    const mid = (min + max) / 2;
    const fmt = (v) => (integers ? Math.round(v) : Math.round(v * 10) / 10);
    return [min, mid, max].map((v) => ({ v, label: String(fmt(v)) }));
}

export default function AreaTrend({
    data,
    height = 240,
    yDomain,
    integers = false,
    formatValue = (v) => String(v),
    ariaLabel,
}) {
    const [hover, setHover] = useState(null); // index into data

    if (!data || data.length === 0) {
        return <div style={{ height }} aria-hidden="true" />;
    }

    const values = data.map((d) => d.value);
    const dataMin = Math.min(...values);
    const dataMax = Math.max(...values);
    const [yMin, yMax] = yDomain || [
        Math.max(0, Math.floor(dataMin - (dataMax - dataMin || 1) * 0.15)),
        Math.ceil(dataMax + (dataMax - dataMin || 1) * 0.15),
    ];

    const W = 600;
    const H = height;
    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;
    const x = (i) => PAD.left + (data.length === 1 ? plotW / 2 : (i / (data.length - 1)) * plotW);
    const y = (v) => PAD.top + plotH - ((Math.min(Math.max(v, yMin), yMax) - yMin) / (yMax - yMin)) * plotH;

    const linePath = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L${x(data.length - 1).toFixed(1)},${(PAD.top + plotH).toFixed(1)} L${x(0).toFixed(1)},${(PAD.top + plotH).toFixed(1)} Z`;

    // Sparse date labels: start, middle, end.
    const labelIdx = data.length <= 3
        ? data.map((_, i) => i)
        : [0, Math.floor((data.length - 1) / 2), data.length - 1];
    const ticks = niceTicks(yMin, yMax, integers);

    const hovered = hover != null ? data[hover] : null;

    return (
        <div className="relative w-full" style={{ height }} dir="ltr">
            <svg
                viewBox={`0 0 ${W} ${H}`}
                preserveAspectRatio="none"
                className="h-full w-full"
                role="img"
                aria-label={ariaLabel}
                onMouseLeave={() => setHover(null)}
            >
                <defs>
                    <linearGradient id="area-trend-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
                    </linearGradient>
                </defs>

                {/* Y gridlines + tick labels */}
                {ticks.map(({ v, label }) => (
                    <g key={v}>
                        <line
                            x1={PAD.left} x2={W - PAD.right}
                            y1={y(v)} y2={y(v)}
                            stroke="var(--color-border)" strokeWidth="1"
                        />
                        <text
                            x={PAD.left - 6} y={y(v) + 3}
                            textAnchor="end"
                            fontSize="10" fontFamily="JetBrains Mono, monospace"
                            fill="var(--color-muted-foreground)"
                        >
                            {label}
                        </text>
                    </g>
                ))}

                <path d={areaPath} fill="url(#area-trend-fill)" />
                <path d={linePath} fill="none" stroke="var(--color-chart-1)" strokeWidth="2" />

                {/* X date labels (sparse) + hover marker */}
                {labelIdx.map((i) => (
                    <text
                        key={i}
                        x={x(i)}
                        y={H - 6}
                        textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}
                        fontSize="10" fontFamily="JetBrains Mono, monospace"
                        fill="var(--color-muted-foreground)"
                    >
                        {data[i].date}
                    </text>
                ))}
                {hover != null && (
                    <g>
                        <line
                            x1={x(hover)} x2={x(hover)}
                            y1={PAD.top} y2={PAD.top + plotH}
                            stroke="var(--color-border)" strokeWidth="1"
                        />
                        <circle cx={x(hover)} cy={y(data[hover].value)} r="3" fill="var(--color-chart-1)" />
                    </g>
                )}

                {/* Hover hit zones: one full-height column per datum */}
                {data.map((d, i) => (
                    <rect
                        key={d.date + i}
                        x={x(i) - plotW / (2 * Math.max(data.length - 1, 1))}
                        y={0}
                        width={plotW / Math.max(data.length - 1, 1)}
                        height={H}
                        fill="transparent"
                        onMouseEnter={() => setHover(i)}
                    />
                ))}
            </svg>

            {/* Tooltip floats above the hovered column, clamped to the box */}
            {hovered && (
                <div
                    className="pointer-events-none absolute z-10 border border-border bg-popover px-3 py-2"
                    style={{
                        left: `min(calc(${(x(hover) / W) * 100}% - 40px), calc(100% - 96px))`,
                        top: 4,
                    }}
                >
                    <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-header) text-muted-foreground">
                        {hovered.date}
                    </p>
                    <p className="font-mono text-sm text-foreground">{formatValue(hovered.value)}</p>
                </div>
            )}
        </div>
    );
}
