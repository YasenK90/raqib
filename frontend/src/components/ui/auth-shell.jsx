import { Shield } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Kicker } from '@/components/ui/kicker';

// AuthShell — editorial register for public/auth pages (CLAUDE.md v2.2 §5 + Phase 3).
// variant="split"    → 100vh two-column BT6 hero (Login/Signup)
// variant="centered" → single-column minimal (ForgotPassword/AuthCallback/AcceptInvite)
// Both carry the glow radials (--gold-wash / --steel-wash) + sec-fade bottom edge.
// Auth pages render OUTSIDE Layout — this shell provides their centering.

const glowBg =
  'bg-[radial-gradient(ellipse_55%_50%_at_65%_35%,var(--gold-wash),transparent),radial-gradient(ellipse_40%_60%_at_15%_80%,var(--steel-wash),transparent)]';

const secFade =
  'before:pointer-events-none before:absolute before:inset-x-0 before:bottom-0 before:h-[120px] before:bg-gradient-to-b before:from-transparent before:to-background';

function BrandMark({ className }) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border border-primary/60 bg-primary/10">
        <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
      </div>
      <div>
        <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-kicker) text-foreground">
          Sentinel
        </p>
        <p className="font-display text-sm italic leading-tight text-muted-foreground">
          The defacement watch
        </p>
      </div>
    </div>
  );
}

export const AuthShell = ({
  variant = 'split',
  children,
  kicker = 'Secure access',
  headline,
  sub,
}) => {
  if (variant === 'centered') {
    return (
      <div
        className={cn(
          'relative flex min-h-screen items-center justify-center bg-background px-6 py-12',
          glowBg,
          secFade
        )}
      >
        <div className="absolute left-6 top-6">
          <BrandMark />
        </div>
        <div className="w-full max-w-[400px]">{children}</div>
      </div>
    );
  }

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-2">
      {/* Brand panel — full BT6 editorial hero */}
      <div
        className={cn(
          'relative hidden flex-col justify-center overflow-hidden px-12 lg:flex',
          glowBg,
          secFade
        )}
      >
        <div className="relative z-10 max-w-[480px] space-y-8">
          <BrandMark />
          <div className="space-y-4">
            <Kicker>{kicker}</Kicker>
            <h1 className="font-display text-5xl font-medium leading-[1.1] text-foreground">
              {headline}
            </h1>
            {sub && (
              <p className="max-w-[600px] text-[1.05rem] leading-[1.75] text-muted-foreground">
                {sub}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Form panel */}
      <div className={cn('relative flex items-center justify-center px-6 py-12 lg:py-0', glowBg, 'lg:bg-none')}>
        <div className="absolute left-6 top-6 lg:hidden">
          <BrandMark />
        </div>
        <div className="w-full max-w-[400px]">{children}</div>
      </div>
    </div>
  );
};
