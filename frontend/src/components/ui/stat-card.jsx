import { TrendingDown, TrendingUp } from "lucide-react"
import { cn } from "@/lib/utils"

// StatCard — dossier stat cell: kicker-styled label, big mono value, trend arrow.
// Designed to live inside a DossierGrid (1px-rule collection), not standalone.
// Per plan Acceptance Criteria: value + trend only — no sparklines (no aggregate
// per-stat series exists in api.js; backend follow-up filed in ADR).
const StatCard = ({ label, value, trend, trendValue, className, ...props }) => {
  const TrendIcon = trend === "down" ? TrendingDown : TrendingUp
  const trendColor =
    trend === "down"
      ? "text-status-down"
      : trend === "up"
        ? "text-status-healthy"
        : "text-muted-foreground"

  return (
    <div className={cn("space-y-3", className)} {...props}>
      <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-kicker) text-muted-foreground">
        {label}
      </p>
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-3xl font-medium text-foreground">{value}</span>
        {trend && trendValue && (
          <span className={cn("flex items-center gap-1 font-mono text-[0.6875rem]", trendColor)}>
            <TrendIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {trendValue}
          </span>
        )}
      </div>
    </div>
  )
}

export { StatCard }
