import { cn } from "@/lib/utils"

// StatusDot — color-coded status indicator. The dot itself is the app's single
// rounded-full exemption (§3 sharp-corner policy). Colors = --status-* tokens.
const STATUS_COLORS = {
  healthy: "bg-status-healthy",
  up: "bg-status-healthy",
  down: "bg-status-down",
  critical: "bg-status-down",
  warning: "bg-status-warning",
  degraded: "bg-status-warning",
  pending: "bg-status-pending",
  unknown: "bg-status-pending",
  info: "bg-status-info",
}

const StatusDot = ({ status = "unknown", className, pulse = false, ...props }) => (
  <span
    className={cn(
      "inline-block h-2 w-2 shrink-0 rounded-full",
      STATUS_COLORS[status] || STATUS_COLORS.unknown,
      pulse && status === "down" && "animate-pulse",
      className
    )}
    aria-label={`status: ${status}`}
    {...props}
  />
)

export { StatusDot }
