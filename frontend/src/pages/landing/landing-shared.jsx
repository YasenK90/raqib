import { Shield } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

// Copied verbatim from auth-shell.jsx (do NOT import from that file — keep it untouched).
export const glowBg =
  "bg-[radial-gradient(ellipse_55%_50%_at_65%_35%,var(--gold-wash),transparent),radial-gradient(ellipse_40%_60%_at_15%_80%,var(--steel-wash),transparent)]";

export const secFade =
  "before:pointer-events-none before:absolute before:inset-x-0 before:bottom-0 before:h-[120px] before:bg-gradient-to-b before:from-transparent before:to-background";

export function BrandMark({ className, to }) {
  const inner = (
    <div className={cn("flex items-center gap-3", className)}>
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
  return to ? <Link to={to} aria-label="Sentinel home">{inner}</Link> : inner;
}
