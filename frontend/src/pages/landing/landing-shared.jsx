import { Shield } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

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
