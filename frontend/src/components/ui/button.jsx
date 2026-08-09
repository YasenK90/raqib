import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

// DOSSIER RESTYLE (see DO-NOT-REGENERATE.md):
// base = sharp 2px radius, JetBrains Mono, 11px floor, uppercase, tracked-out
// default = gold + 1px brighter border + hover glow (BT6 btn-p)
// outline = BT6 btn-g (transparent, muted border, brightens on hover)
// magnetic = default + pulsing gold outline (BT6 btn-mag / ctaPulse) — auth heroes only
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[2px] font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-button) transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground border border-primary/80 hover:bg-primary hover:shadow-[0_4px_24px_var(--gold-dim)]",
        magnetic:
          "relative bg-primary text-primary-foreground border border-primary/80 hover:bg-primary hover:shadow-[0_4px_24px_var(--gold-dim)] after:absolute after:-inset-px after:rounded-[2px] after:pointer-events-none after:border after:border-primary after:opacity-0 after:animate-cta-pulse",
        destructive:
          "bg-destructive text-destructive-foreground border border-destructive/80 hover:bg-destructive/90",
        outline:
          "border border-border bg-transparent text-muted-foreground hover:text-foreground hover:border-muted-foreground/50 hover:bg-accent/50",
        secondary:
          "bg-secondary text-secondary-foreground border border-border hover:bg-accent",
        ghost: "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
        link: "text-status-info underline-offset-4 hover:underline normal-case tracking-normal font-sans text-sm font-normal",
      },
      size: {
        default: "h-10 px-5 py-2",
        sm: "h-9 px-3",
        lg: "h-12 px-9 py-[17px]",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button"
  return (
    <Comp
      className={cn(buttonVariants({ variant, size, className }))}
      ref={ref}
      {...props} />
  );
})
Button.displayName = "Button"

export { Button, buttonVariants }
