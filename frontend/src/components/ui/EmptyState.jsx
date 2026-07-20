import React from 'react';

export function EmptyState({ icon, title, description, children, className = '' }) {
  return (
    <div
      style={{
        padding: '3.5rem 1.5rem',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
      }}
      className={`animate-scale-in ${className}`}
    >
      {icon && (
        <div
          style={{
            width: '3.25rem',
            height: '3.25rem',
            borderRadius: 'var(--radius-lg)',
            backgroundColor: 'var(--color-surface-3)',
            border: '1px solid var(--color-border-default)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '1.25rem',
            color: 'var(--color-text-tertiary)',
          }}
        >
          {icon}
        </div>
      )}
      <h3
        style={{
          fontFamily: 'var(--font-display)',
          fontSize: '0.9375rem',
          fontWeight: 600,
          color: 'var(--color-text-primary)',
          marginBottom: '0.5rem',
          letterSpacing: '-0.01em',
        }}
      >
        {title}
      </h3>
      {description && (
        <p
          style={{
            fontSize: '0.8125rem',
            color: 'var(--color-text-tertiary)',
            maxWidth: '22rem',
            lineHeight: 1.6,
            marginBottom: '1.5rem',
          }}
        >
          {description}
        </p>
      )}
      {children}
    </div>
  );
}
