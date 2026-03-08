import React from 'react';

const variants = {
  success: 'bg-success-muted text-success border-success/20',
  danger:  'bg-danger-muted text-danger border-danger/20',
  warning: 'bg-warning-muted text-warning border-warning/20',
  info:    'bg-info-muted text-info border-info/20',
  neutral: 'bg-surface-2 text-text-secondary border-border-default',
  brand:   'bg-brand-500/15 text-brand-400 border-brand-500/20',
};

export function Badge({ variant = 'neutral', children, className = '', dot = false, ...props }) {
  return (
    <span
      className={`
        inline-flex items-center gap-1.5 px-2.5 py-0.5
        rounded-full text-[0.6875rem] font-semibold uppercase tracking-wide
        border
        ${variants[variant] || variants.neutral}
        ${className}
      `.trim()}
      {...props}
    >
      {dot && (
        <span className={`w-1.5 h-1.5 rounded-full bg-current`} />
      )}
      {children}
    </span>
  );
}
