import { cn } from "@/lib/utils"

// Kicker — BT6 mono section label: 11px floor (§2), tracked 0.25em, gold,
// leading 32px hairline rule. Never render on bg-primary surfaces (gold-on-gold).
const Kicker = ({ children, className, rule = true, ...props }) => (
  <p
    className={cn(
      "flex items-center gap-4 font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-kicker) text-primary",
      className
    )}
    {...props}
  >
    {rule && <span className="h-px w-8 shrink-0 bg-primary/60" aria-hidden="true" />}
    <span>{children}</span>
  </p>
)

export { Kicker }
