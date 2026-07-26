import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { BrandMark } from "./landing-shared";

// Fixed top bar (nav.sc recipe). Auth-aware CTA: reading user/loading is a pure read.
// AuthProvider gates children on !loading, so loading is already false here — the
// loading branch is defensive only.
export function LandingNav() {
  const { user, loading } = useAuth();

  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-border bg-background/94 backdrop-blur-xl backdrop-saturate-[1.2]">
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <BrandMark to="/" />
        <div className="flex items-center gap-3">
          {loading ? null : user ? (
            <Button asChild size="sm">
              <Link to="/dashboard">Go to dashboard</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link to="/login">Sign in</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/signup">Start free</Link>
              </Button>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
