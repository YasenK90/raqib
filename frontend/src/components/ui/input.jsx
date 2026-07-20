import * as React from "react"

import { cn } from "@/lib/utils"

// DOSSIER RESTYLE (see DO-NOT-REGENERATE.md): rounded-[2px], mono for data fields,
// ring-2 gold focus (amendment 9 — 1px rings too thin at ops-glance distance)
const Input = React.forwardRef(({ className, type, ...props }, ref) => {
  return (
    <input
      type={type}
      className={cn(
        "flex h-10 w-full rounded-[2px] border border-input bg-background px-3 py-2 font-mono text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      ref={ref}
      {...props} />
  );
})
Input.displayName = "Input"

export { Input }
