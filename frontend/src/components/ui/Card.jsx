import React from 'react';

export function Card({ children, className = '', hover = false, ...props }) {
  return (
    <div
      style={{
        backgroundColor: 'var(--color-surface-1)',
        border: '1px solid var(--color-border-default)',
        borderRadius: 'var(--radius-md)',
        ...(hover ? { transition: 'border-color var(--duration-normal) ease, background-color var(--duration-normal) ease' } : {}),
      }}
      className={`${hover ? 'hover:cursor-pointer' : ''} ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ children, className = '', ...props }) {
  return (
    <div
      style={{
        padding: '0.875rem 1.25rem',
        borderBottom: '1px solid var(--color-border-default)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
      }}
      className={className}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardBody({ children, className = '', ...props }) {
  return (
    <div
      style={{ padding: '1.25rem' }}
      className={className}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardFooter({ children, className = '', ...props }) {
  return (
    <div
      style={{
        padding: '0.75rem 1.25rem',
        borderTop: '1px solid var(--color-border-default)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: '0.75rem',
      }}
      className={className}
      {...props}
    >
      {children}
    </div>
  );
}
