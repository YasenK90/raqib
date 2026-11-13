import React from 'react';
import { useLocale } from '../../contexts/LocaleContext';
import { cn } from '@/lib/utils';

// INTEGRITY DIAL — the domain's 0–100 score as a compact semicircle. Pure
// presentational: score and version come from the API, colors from the tier.

const TIER = {
    good: { color: 'var(--status-healthy)', label: 'status.integrity.good' },
    fair: { color: 'var(--status-warning)', label: 'status.integrity.fair' },
    poor: { color: 'var(--status-down)', label: 'status.integrity.poor' },
};

function tierOf(score) {
    if (score >= 80) return TIER.good;
    if (score >= 50) return TIER.fair;
    return TIER.poor;
}

/**
 * @param {number} score — 0–100
 * @param {number} version — score definition version (tooltip)
 * @param {string} className
 */
export function IntegrityDial({ score, version, className }) {
    const { t } = useLocale();
    const tier = tierOf(score);
    // Semicircle from 180° to 0°; dash-array fraction of a half-circle (r=45).
    const half = Math.PI * 45;
    const filled = (score / 100) * half;

    return (
        <div className={cn('flex flex-col items-center', className)}>
            <svg viewBox="0 0 100 58" className="w-28" role="img" aria-label={`Integrity score ${score} of 100`}>
                <path d="M 5 53 A 45 45 0 0 1 95 53" fill="none" stroke="var(--muted)" strokeWidth="7" strokeLinecap="round" />
                <path
                    d="M 5 53 A 45 45 0 0 1 95 53"
                    fill="none"
                    stroke={tier.color}
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={`${filled} ${half}`}
                />
                <text x="50" y="46" textAnchor="middle" className="fill-foreground" style={{ fontSize: 18, fontWeight: 600 }}>
                    {score}
                </text>
            </svg>
            <span className="mt-1 font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge)" style={{ color: tier.color }}>
                {t(tier.label)}
            </span>
            <span className="font-mono text-[0.65rem] text-muted-foreground">v{version}</span>
        </div>
    );
}
