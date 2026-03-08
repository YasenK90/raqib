import React from 'react';

const variants = {
  primary:
    'bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-[0_1px_3px_rgba(99,102,241,0.3)] hover:from-brand-400 hover:to-brand-600 hover:shadow-[0_4px_15px_rgba(99,102,241,0.4)] hover:-translate-y-px active:translate-y-0',
  secondary:
    'bg-surface-1 text-text-secondary border border-border-default hover:bg-surface-2 hover:border-border-hover hover:text-text-primary',
  ghost:
    'bg-transparent text-text-secondary hover:bg-surface-2 hover:text-text-primary',
  danger:
    'bg-danger-muted text-danger border border-danger/20 hover:bg-danger/20 hover:border-danger/30',
  outline:
    'bg-transparent text-brand-400 border border-brand-500/30 hover:bg-brand-500/10 hover:border-brand-500/50',
};

const sizes = {
  sm: 'px-2.5 py-1 text-xs gap-1.5 rounded-[var(--radius-xs)]',
  md: 'px-4 py-2 text-[0.8125rem] gap-2 rounded-[var(--radius-sm)]',
  lg: 'px-5 py-2.5 text-sm gap-2.5 rounded-[var(--radius-sm)]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  children,
  className = '',
  ...props
}) {
  return (
    <button
      disabled={disabled || loading}
      className={`
        inline-flex items-center justify-center font-medium whitespace-nowrap
        transition-all duration-[var(--duration-fast)] ease-out
        cursor-pointer relative overflow-hidden
        disabled:opacity-50 disabled:cursor-not-allowed disabled:!translate-y-0
        ${variants[variant] || variants.primary}
        ${sizes[size] || sizes.md}
        ${className}
      `.trim()}
      {...props}
    >
      {loading && (
        <svg className="animate-spin h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
      )}
      {children}
    </button>
  );
}

export function IconButton({ variant = 'ghost', size = 'md', className = '', children, ...props }) {
  const iconSizes = {
    sm: 'p-1 rounded-[var(--radius-xs)]',
    md: 'p-1.5 rounded-[var(--radius-sm)]',
    lg: 'p-2 rounded-[var(--radius-sm)]',
  };

  return (
    <button
      className={`
        inline-flex items-center justify-center
        transition-all duration-[var(--duration-fast)] ease-out cursor-pointer
        border-none
        ${variant === 'ghost' ? 'bg-transparent text-text-tertiary hover:bg-surface-2 hover:text-text-primary' : variants[variant]}
        ${iconSizes[size] || iconSizes.md}
        ${className}
      `.trim()}
      {...props}
    >
      {children}
    </button>
  );
}
