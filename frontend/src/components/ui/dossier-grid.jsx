import * as React from "react"
import { Link } from "react-router-dom"
import { cn } from "@/lib/utils"

// DossierGrid — BT6 1px-rule card collection (ops-gr/ars-gr pattern):
// gap-px over a border-colored track draws hairline separators between cells.
// Depth comes from surface steps, never shadows.
const DossierGrid = React.forwardRef(({ className, cols, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "grid grid-cols-1 gap-px border border-border bg-border",
      cols || "sm:grid-cols-2 lg:grid-cols-4",
      className
    )}
    {...props}
  />
))
DossierGrid.displayName = "DossierGrid"

// DossierCell — plain cell. Pass `to` to render the whole cell as a Link
// (Dashboard stat cards, domain map) with gold focus-visible outline.
const DossierCell = React.forwardRef(({ className, to, ...props }, ref) => {
  const cellClass = cn(
    "block bg-card p-6 transition-colors hover:bg-accent",
    to && "focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2",
    className
  )
  if (to) {
    return <Link ref={ref} to={to} className={cellClass} {...props} />
  }
  return <div ref={ref} className={cellClass} {...props} />
})
DossierCell.displayName = "DossierCell"

// DossierRow — list row with BT6 pr-i leading-edge hover sweep:
// a fill animates width 0→100% behind the content; gold leading edge variant available.
// Logical start-0 / border-s so the sweep begins at the reading edge in both
// directions — a grep for `-l-` does not find the arbitrary before:left-0.
const DossierRow = React.forwardRef(({ className, to, gold, ...props }, ref) => {
  const rowClass = cn(
    "relative isolate block overflow-hidden transition-colors",
    "before:absolute before:inset-y-0 before:start-0 before:-z-10 before:w-0 before:bg-accent before:transition-[width] before:duration-[250ms] hover:before:w-full",
    gold && "before:border-s-2 before:border-primary",
    to && "focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2",
    className
  )
  if (to) {
    return <Link ref={ref} to={to} className={rowClass} {...props} />
  }
  return <div ref={ref} className={rowClass} {...props} />
})
DossierRow.displayName = "DossierRow"

export { DossierGrid, DossierCell, DossierRow }
