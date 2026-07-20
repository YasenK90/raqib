import * as React from "react"
import { cn } from "@/lib/utils"

// Reveal — BT6 .rv scroll reveal: opacity 0 + translateY(24px) → visible,
// 550ms cubic-bezier(.16,1,.3,1). Scope: Dashboard sections, auth hero content,
// EmptyStates. NEVER inside Table/Dialog/Sheet or on >20-row lists.
// Reduced-motion users get the final state via the global CSS gate in index.css.
//
// useReveal: IntersectionObserver, threshold 0.15, unobserves after first fire.
// StrictMode-safe (cleanup unobserves; idempotent re-mount) and jsdom-safe
// (guards missing IntersectionObserver by revealing immediately).

function useReveal() {
  const ref = React.useRef(null)
  const [revealed, setRevealed] = React.useState(false)

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === "undefined") {
      setRevealed(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setRevealed(true)
            io.unobserve(entry.target)
          }
        }
      },
      { threshold: 0.15 }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return { ref, revealed }
}

const Reveal = ({ children, className, delay = 0, as: Tag = "div", ...props }) => {
  const { ref, revealed } = useReveal()
  return (
    <Tag
      ref={ref}
      data-reveal
      className={cn(
        "transition-all duration-[550ms] ease-[cubic-bezier(.16,1,.3,1)]",
        revealed ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0",
        className
      )}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
      {...props}
    >
      {children}
    </Tag>
  )
}

export { Reveal, useReveal }
