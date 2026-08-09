import * as React from "react"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

// DOSSIER RESTYLE (see DO-NOT-REGENERATE.md):
// base = sharp 2px radius, JetBrains Mono, 11px floor, uppercase, tracked
// status variants (success/warning/info) = text + border with ~40%-alpha subtle fill
// (BT6 --ws pattern) — never solid fills except destructive
const badgeVariants = cva(
  "inline-flex items-center rounded-[2px] border px-2.5 py-0.5 font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-badge) transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground",
        secondary:
          "border-border bg-secondary text-secondary-foreground",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground",
        outline: "border-border text-foreground",
        success:
          "border-status-healthy/60 bg-status-healthy/10 text-status-healthy",
        warning:
          "border-status-warning/60 bg-status-warning/10 text-status-warning",
        info:
          "border-status-info/60 bg-status-info/10 text-status-info",
        down:
          "border-status-down/60 bg-status-down/10 text-status-down",
        pending:
          "border-status-pending/60 bg-status-pending/10 text-status-pending",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant,
  ...props
}) {
  return (<div className={cn(badgeVariants({ variant }), className)} {...props} />);
}

export { Badge, badgeVariants }
