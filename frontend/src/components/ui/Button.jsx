import React from 'react';

const VARIANTS = {
  primary: {
    base: {
      background: 'var(--color-brand-600)',
      color: '#fff',
      border: '1px solid var(--color-brand-700)',
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)',
    },
    hover: 'var(--color-brand-500)',
  },
  secondary: {
    base: {
      background: 'var(--color-surface-2)',
      color: 'var(--color-text-secondary)',
      border: '1px solid var(--color-border-default)',
    },
    hover: 'var(--color-surface-3)',
  },
  ghost: {
    base: {
      background: 'transparent',
      color: 'var(--color-text-secondary)',
      border: '1px solid transparent',
    },
    hover: 'var(--color-surface-2)',
  },
  danger: {
    base: {
      background: 'rgba(240, 92, 92, 0.08)',
      color: 'var(--color-danger)',
      border: '1px solid rgba(240, 92, 92, 0.20)',
    },
    hover: 'rgba(240, 92, 92, 0.14)',
  },
  outline: {
    base: {
      background: 'transparent',
      color: 'var(--color-brand-400)',
      border: '1px solid rgba(92, 106, 240, 0.35)',
    },
    hover: 'rgba(92, 106, 240, 0.08)',
  },
};

const SIZES = {
  sm: { padding: '0.25rem 0.625rem', fontSize: '0.75rem',   borderRadius: 'var(--radius-xs)', gap: '0.375rem' },
  md: { padding: '0.4375rem 0.875rem', fontSize: '0.8125rem', borderRadius: 'var(--radius-sm)', gap: '0.5rem'  },
  lg: { padding: '0.5625rem 1.125rem', fontSize: '0.875rem',  borderRadius: 'var(--radius-sm)', gap: '0.5rem'  },
};

export function Button({
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  children,
  className = '',
  style: styleProp = {},
  onMouseEnter,
  onMouseLeave,
  ...props
}) {
  const [hovered, setHovered] = React.useState(false);
  const v = VARIANTS[variant] || VARIANTS.primary;
  const s = SIZES[size] || SIZES.md;

  const baseStyle = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    cursor: disabled || loading ? 'not-allowed' : 'pointer',
    opacity: disabled || loading ? 0.45 : 1,
    transition: 'background-color var(--duration-fast) ease, opacity var(--duration-fast) ease, border-color var(--duration-fast) ease',
    outline: 'none',
    fontFamily: 'var(--font-body)',
    letterSpacing: '0.01em',
    userSelect: 'none',
    ...v.base,
    ...s,
    ...(hovered && !disabled && !loading ? { backgroundColor: v.hover } : {}),
    ...styleProp,
  };

  return (
    <button
      disabled={disabled || loading}
      style={baseStyle}
      className={className}
      onMouseEnter={e => { setHovered(true); onMouseEnter?.(e); }}
      onMouseLeave={e => { setHovered(false); onMouseLeave?.(e); }}
      {...props}
    >
      {loading && (
        <svg
          style={{ width: '0.875rem', height: '0.875rem', flexShrink: 0, animation: 'spin 0.6s linear infinite' }}
          viewBox="0 0 24 24"
          fill="none"
        >
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeOpacity="0.25" />
          <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      )}
      {children}
    </button>
  );
}

export function IconButton({ variant = 'ghost', size = 'md', className = '', children, style: styleProp = {}, onMouseEnter, onMouseLeave, ...props }) {
  const [hovered, setHovered] = React.useState(false);
  const v = VARIANTS[variant] || VARIANTS.ghost;

  const iconSizes = {
    sm: { padding: '0.25rem',   borderRadius: 'var(--radius-xs)' },
    md: { padding: '0.375rem',  borderRadius: 'var(--radius-sm)' },
    lg: { padding: '0.5rem',    borderRadius: 'var(--radius-sm)' },
  };
  const s = iconSizes[size] || iconSizes.md;

  return (
    <button
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        transition: 'background-color var(--duration-fast) ease, color var(--duration-fast) ease',
        outline: 'none',
        border: 'none',
        fontFamily: 'var(--font-body)',
        ...v.base,
        ...s,
        ...(hovered ? { backgroundColor: v.hover } : {}),
        ...styleProp,
      }}
      className={className}
      onMouseEnter={e => { setHovered(true); onMouseEnter?.(e); }}
      onMouseLeave={e => { setHovered(false); onMouseLeave?.(e); }}
      {...props}
    >
      {children}
    </button>
  );
}
