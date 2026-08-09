import { Link } from "react-router-dom";
import { BrandMark } from "./landing-shared";

export function LandingFooter() {
  return (
    <footer className="border-t border-border px-6 py-12">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
        <BrandMark />
        <div className="flex items-center gap-6 font-mono text-[0.6875rem] uppercase tracking-(--tracking-button) text-muted-foreground">
          <Link to="/login" className="hover:text-foreground">Sign in</Link>
          <Link to="/signup" className="hover:text-foreground">Start free</Link>
        </div>
      </div>
      <p className="mx-auto mt-8 max-w-6xl text-xs text-muted-foreground">
        © Sentinel — the defacement watch.
      </p>
    </footer>
  );
}
