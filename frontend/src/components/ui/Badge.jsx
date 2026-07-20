import React from 'react';

const VARIANTS = {
  success: {
    background: 'rgba(34, 212, 122, 0.10)',
    color: 'var(--color-success)',
    border: '1px solid rgba(34, 212, 122, 0.20)',
  },
  danger: {
    background: 'rgba(240, 92, 92, 0.08)',
    color: 'var(--color-danger)',
    border: '1px solid rgba(240, 92, 92, 0.18)',
  },
  warning: {
    background: 'rgba(245, 166, 35, 0.10)',
    color: 'var(--color-warning)',
    border: '1px solid rgba(245, 166, 35, 0.20)',
  },
  info: {
    background: 'rgba(56, 189, 248, 0.10)',
    color: 'var(--color-info)',
    border: '1px solid rgba(56, 189, 248, 0.20)',
  },
  neutral: {
    background: 'var(--color-surface-3)',
    color: 'var(--color-text-secondary)',
    border: '1px solid var(--color-border-default)',
  },
  brand: {
    background: 'rgba(92, 106, 240, 0.12)',
    color: 'var(--color-brand-400)',
    border: '1px solid rgba(92, 106, 240, 0.22)',
  },
};

const DOT_COLORS = {
  success: 'var(--color-success)',
  danger:  'var(--color-danger)',
  warning: 'var(--color-warning)',
  info:    'var(--color-info)',
  neutral: 'var(--color-text-tertiary)',
  brand:   'var(--color-brand-400)',
};

export function Badge({ variant = 'neutral', children, className = '', dot = false, ...props }) {
  const style = VARIANTS[variant] || VARIANTS.neutral;

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.375rem',
        padding: '0.1875rem 0.5rem',
        borderRadius: '4px',
        fontSize: '0.6875rem',
        fontWeight: 600,
        letterSpacing: '0.04em',
        textTransform: 'uppercase',
        whiteSpace: 'nowrap',
        fontFamily: 'var(--font-body)',
        ...style,
      }}
      className={className}
      {...props}
    >
      {dot && (
        <span
          style={{
            width: '5px',
            height: '5px',
            borderRadius: '50%',
            backgroundColor: DOT_COLORS[variant] || DOT_COLORS.neutral,
            flexShrink: 0,
          }}
        />
      )}
      {children}
    </span>
  );
}
