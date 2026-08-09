import * as React from "react"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

// DOSSIER RESTYLE (see DO-NOT-REGENERATE.md): rounded-none + variant-colored
// 2px leading-edge rule. Logical border-s so the rule follows reading direction
// — in RTL the leading edge is the right.
const alertVariants = cva(
  "relative w-full rounded-none border border-s-2 p-4 [&>svg~*]:ps-7 [&>svg+div]:translate-y-[-3px] [&>svg]:absolute [&>svg]:start-4 [&>svg]:top-4",
  {
    variants: {
      variant: {
        default: "border-border border-s-primary bg-card text-foreground [&>svg]:text-primary",
        destructive:
          "border-border border-s-destructive bg-card text-foreground [&>svg]:text-destructive",
        warning:
          "border-border border-s-status-warning bg-card text-foreground [&>svg]:text-status-warning",
        success:
          "border-border border-s-status-healthy bg-card text-foreground [&>svg]:text-status-healthy",
        info:
          "border-border border-s-status-info bg-card text-foreground [&>svg]:text-status-info",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

const Alert = React.forwardRef(({ className, variant, ...props }, ref) => (
  <div
    ref={ref}
    role="alert"
    className={cn(alertVariants({ variant }), className)}
    {...props} />
))
Alert.displayName = "Alert"

const AlertTitle = React.forwardRef(({ className, ...props }, ref) => (
  <h5
    ref={ref}
    className={cn("mb-1 font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-badge) leading-none", className)}
    {...props} />
))
AlertTitle.displayName = "AlertTitle"

const AlertDescription = React.forwardRef(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("text-sm text-muted-foreground [&_p]:leading-relaxed", className)}
    {...props} />
))
AlertDescription.displayName = "AlertDescription"

export { Alert, AlertTitle, AlertDescription }
