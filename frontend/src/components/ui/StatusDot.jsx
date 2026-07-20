import React from 'react';

const STATUS = {
  healthy:     { color: 'var(--color-success)',   pulse: false },
  down:        { color: 'var(--color-danger)',    pulse: true  },
  defaced:     { color: 'var(--color-danger)',    pulse: true  },
  ssl_warning: { color: 'var(--color-warning)',   pulse: false },
  pending:     { color: 'var(--color-text-tertiary)', pulse: false },
};

export function StatusDot({ status = 'pending', size = 'sm', className = '' }) {
  const cfg = STATUS[status] || STATUS.pending;
  const dim = size === 'lg' ? 10 : 7;

  return (
    <span
      style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}
      className={className}
    >
      {cfg.pulse && (
        <span
          style={{
            position: 'absolute',
            inset: -3,
            borderRadius: '50%',
            backgroundColor: cfg.color,
            opacity: 0.25,
          }}
          className="animate-pulse"
        />
      )}
      <span
        style={{
          width: dim,
          height: dim,
          borderRadius: '50%',
          backgroundColor: cfg.color,
          display: 'block',
          flexShrink: 0,
        }}
      />
    </span>
  );
}
