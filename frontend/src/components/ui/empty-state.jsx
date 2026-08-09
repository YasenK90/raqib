import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

// EmptyState — centered message: Lucide icon (pass a component, never hand-rolled SVG),
// serif headline, mono sub, optional gold CTA.
const EmptyState = ({ icon: Icon, title, message, actionLabel, onAction, className, ...props }) => (
  <div
    className={cn(
      "flex flex-col items-center justify-center gap-4 border border-border bg-card px-6 py-16 text-center",
      className
    )}
    {...props}
  >
    {Icon && (
      <div className="flex h-12 w-12 items-center justify-center border border-border bg-background">
        <Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      </div>
    )}
    <h3 className="font-display text-2xl font-medium text-foreground">{title}</h3>
    {message && (
      <p className="max-w-md font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
        {message}
      </p>
    )}
    {actionLabel && onAction && (
      <Button className="mt-2" onClick={onAction}>
        {actionLabel}
      </Button>
    )}
  </div>
)

export { EmptyState }
