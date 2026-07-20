import * as React from "react"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

// DOSSIER RESTYLE (see DO-NOT-REGENERATE.md): rounded-none + variant-colored 2px left rule
const alertVariants = cva(
  "relative w-full rounded-none border border-l-2 p-4 [&>svg~*]:pl-7 [&>svg+div]:translate-y-[-3px] [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4",
  {
    variants: {
      variant: {
        default: "border-border border-l-primary bg-card text-foreground [&>svg]:text-primary",
        destructive:
          "border-border border-l-destructive bg-card text-foreground [&>svg]:text-destructive",
        warning:
          "border-border border-l-status-warning bg-card text-foreground [&>svg]:text-status-warning",
        success:
          "border-border border-l-status-healthy bg-card text-foreground [&>svg]:text-status-healthy",
        info:
          "border-border border-l-status-info bg-card text-foreground [&>svg]:text-status-info",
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
    className={cn("mb-1 font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.15em] leading-none", className)}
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
