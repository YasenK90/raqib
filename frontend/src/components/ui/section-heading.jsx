import { cn } from "@/lib/utils"
import { Kicker } from "@/components/ui/kicker"

// SectionHeading — BT6 section pattern: kicker → serif display title → muted ss paragraph.
// Used by PageHeader (every protected page) and Dashboard sections.
const SectionHeading = ({ kicker, title, sub, className, titleClassName, ...props }) => (
  <div className={cn("space-y-4", className)} {...props}>
    {kicker && <Kicker>{kicker}</Kicker>}
    <h1
      className={cn(
        "font-display text-4xl font-medium text-foreground md:text-5xl",
        titleClassName
      )}
    >
      {title}
    </h1>
    {sub && (
      <p className="max-w-[600px] text-[1.05rem] leading-[1.75] text-muted-foreground">
        {sub}
      </p>
    )}
  </div>
)

export { SectionHeading }
