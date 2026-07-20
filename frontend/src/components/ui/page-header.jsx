import { cn } from "@/lib/utils"
import { SectionHeading } from "@/components/ui/section-heading"

// PageHeader — every protected page: SectionHeading (kicker + serif title + sub)
// plus an optional right-aligned action slot (usually a gold Button).
const PageHeader = ({ kicker, title, sub, action, className, ...props }) => (
  <div
    className={cn("flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between", className)}
    {...props}
  >
    <SectionHeading kicker={kicker} title={title} sub={sub} />
    {action && <div className="flex shrink-0 items-center gap-2 pb-1">{action}</div>}
  </div>
)

export { PageHeader }
