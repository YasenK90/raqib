import React from 'react';

export function PageHeader({ title, subtitle, children, className = '' }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
        paddingBottom: '1.25rem',
        borderBottom: '1px solid var(--color-border-default)',
        marginBottom: '0.25rem',
      }}
      className={`animate-fade-in ${className}`}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
        <div>
          <h1
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: '1.25rem',
              fontWeight: 700,
              letterSpacing: '-0.02em',
              color: 'var(--color-text-primary)',
              lineHeight: 1.3,
            }}
            className="animate-slide-up"
          >
            {title}
          </h1>
          {subtitle && (
            <p
              style={{
                fontSize: '0.8125rem',
                color: 'var(--color-text-tertiary)',
                marginTop: '0.25rem',
                lineHeight: 1.5,
              }}
              className="animate-slide-up stagger-1"
            >
              {subtitle}
            </p>
          )}
        </div>
        {children && (
          <div style={{ flexShrink: 0 }} className="animate-slide-up stagger-2">
            {children}
          </div>
        )}
      </div>
    </div>
  );
}
