import React from 'react';

const shimmerStyle = {
  borderRadius: 'var(--radius-sm)',
  background: 'linear-gradient(90deg, var(--color-surface-1) 25%, var(--color-surface-2) 50%, var(--color-surface-1) 75%)',
  backgroundSize: '200% 100%',
  animation: 'shimmer 1.6s ease-in-out infinite',
};

export function Skeleton({ className = '', style = {} }) {
  return <div style={{ ...shimmerStyle, ...style }} className={className} aria-hidden="true" />;
}

export function SkeletonCard({ height = '200px' }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading content">
      <div style={{ ...shimmerStyle, height, borderRadius: 'var(--radius-lg)' }} />
      <span className="sr-only">Loading...</span>
    </div>
  );
}

export function SkeletonTable({ rows = 5, cols = 4 }) {
  return (
    <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }} role="status" aria-busy="true">
      <div style={{ display: 'flex', gap: '1rem' }}>
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} style={{ height: '0.625rem', flex: 1 }} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} style={{ display: 'flex', gap: '1rem', animationDelay: `${i * 80}ms` }}>
          {Array.from({ length: cols }).map((_, j) => (
            <Skeleton key={j} style={{ height: '1.125rem', flex: 1 }} />
          ))}
        </div>
      ))}
      <span className="sr-only">Loading...</span>
    </div>
  );
}

export function SkeletonStats({ count = 4 }) {
  return (
    <div
      style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '1rem' }}
      role="status" aria-busy="true"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          style={{
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem',
            backgroundColor: 'var(--color-surface-1)',
            border: '1px solid var(--color-border-default)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
          }}
        >
          <Skeleton style={{ height: '0.75rem', width: '40%' }} />
          <Skeleton style={{ height: '2rem', width: '55%' }} />
          <Skeleton style={{ height: '0.625rem', width: '65%' }} />
        </div>
      ))}
      <span className="sr-only">Loading...</span>
    </div>
  );
}
