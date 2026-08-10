import { cn } from "@/lib/utils"
import { Kicker } from "@/components/ui/kicker"

// SectionHeading — BT6 section pattern: kicker → serif display title → muted ss paragraph.
// Used by PageHeader (every protected page) and Dashboard sections.
// `as` sets the heading level (default "h1") so pages with multiple sections can keep a
// single h1 and use h2 for subordinate sections (a11y heading hierarchy).
const SectionHeading = ({ kicker, title, sub, className, titleClassName, titleDir, as, ...props }) => {
  const Heading = as || "h1";
  return (
    <div className={cn("space-y-4", className)} {...props}>
      {kicker && <Kicker>{kicker}</Kicker>}
      <Heading
        dir={titleDir}
        className={cn(
          "font-display text-4xl font-medium text-foreground md:text-5xl",
          titleClassName
        )}
      >
        {title}
      </Heading>
      {sub && (
        <p className="max-w-[600px] text-[1.05rem] leading-[1.75] text-muted-foreground">
          {sub}
        </p>
      )}
    </div>
  );
}

export { SectionHeading }
