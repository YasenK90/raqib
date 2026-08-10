import { cva } from "class-variance-authority";

// Extracted from toggle.jsx: react-refresh needs component files to export
// only components, and toggle-group.jsx consumes these variants too.
// DOSSIER RESTYLE (see DO-NOT-REGENERATE.md): segmented dossier control —
// rounded-none, mono uppercase micro-labels; on-state = gold fill
export const toggleVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-none font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-button) ring-offset-background transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline:
          "border border-input bg-transparent hover:bg-accent hover:text-accent-foreground",
      },
      size: {
        default: "h-10 px-3 min-w-10",
        sm: "h-9 px-2.5 min-w-9",
        lg: "h-11 px-5 min-w-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)
