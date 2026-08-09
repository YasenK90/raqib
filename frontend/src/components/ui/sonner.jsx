import {
  CircleCheck,
  Info,
  LoaderCircle,
  OctagonX,
  TriangleAlert,
} from "lucide-react"
import { Toaster as Sonner } from "sonner"

// DOSSIER RESTYLE (see DO-NOT-REGENERATE.md): rounded-none, mono title,
// popover surface, left-rule accent per variant via border-l classes.
// NOTE: this app has no next-themes — dark dossier theme is the only theme,
// so we hardcode theme="dark" and drop the next-themes dependency.
const Toaster = ({
  ...props
}) => {
  return (
    <Sonner
      theme="dark"
      className="toaster group"
      icons={{
        success: <CircleCheck className="h-4 w-4 text-status-healthy" />,
        info: <Info className="h-4 w-4 text-status-info" />,
        warning: <TriangleAlert className="h-4 w-4 text-status-warning" />,
        error: <OctagonX className="h-4 w-4 text-destructive" />,
        loading: <LoaderCircle className="h-4 w-4 animate-spin text-primary" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "group toast rounded-none border border-border border-s-2 group-[.toaster]:bg-popover group-[.toaster]:text-foreground group-[.toaster]:shadow-none group-[.toaster]:font-mono",
          title: "group-[.toast]:font-mono group-[.toast]:text-[0.6875rem] group-[.toast]:font-semibold group-[.toast]:uppercase group-[.toast]:tracking-(--tracking-badge)",
          description: "group-[.toast]:text-muted-foreground group-[.toast]:font-sans group-[.toast]:normal-case group-[.toast]:tracking-normal",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground group-[.toast]:rounded-[2px] group-[.toast]:font-mono group-[.toast]:uppercase",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground group-[.toast]:rounded-[2px]",
          success: "group-[.toaster]:border-s-status-healthy",
          info: "group-[.toaster]:border-s-status-info",
          warning: "group-[.toaster]:border-s-status-warning",
          error: "group-[.toaster]:border-s-destructive",
        },
      }}
      {...props} />
  );
}

export { Toaster }
