import React from 'react';

export function Card({ children, className = '', hover = false, ...props }) {
  return (
    <div
      className={`
        bg-surface-1 border border-border-default rounded-[var(--radius-lg)]
        ${hover ? 'transition-all duration-[var(--duration-normal)] ease-[var(--ease-out)] hover:bg-surface-2 hover:border-border-hover hover:-translate-y-0.5 hover:shadow-card' : ''}
        ${className}
      `.trim()}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ children, className = '', ...props }) {
  return (
    <div
      className={`px-5 py-4 border-b border-border-default flex items-center justify-between ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardBody({ children, className = '', ...props }) {
  return (
    <div className={`px-5 py-4 ${className}`.trim()} {...props}>
      {children}
    </div>
  );
}

export function CardFooter({ children, className = '', ...props }) {
  return (
    <div
      className={`px-5 py-3 border-t border-border-default flex items-center justify-end gap-3 ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  );
}
