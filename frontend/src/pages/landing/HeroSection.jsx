import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Kicker } from "@/components/ui/kicker";
import { Reveal } from "@/components/ui/reveal";

export function HeroSection() {
  const { user } = useAuth();

  return (
    <section className="relative flex min-h-[calc(100vh-4rem)] items-center px-6 py-24">
      <Reveal className="mx-auto w-full max-w-6xl space-y-8">
        <Kicker>Defacement watch</Kicker>
        <h1 className="max-w-[900px] font-display text-5xl font-medium leading-[1.1] text-foreground md:text-7xl">
          Every site you run,
          <br />
          under constant watch.
        </h1>
        <p className="max-w-[600px] text-[1.05rem] leading-[1.75] text-muted-foreground">
          Real-time defacement detection, uptime monitoring, and SSL tracking —
          for one site or a thousand, whether they're yours, your clients', or
          your institution's.
        </p>
        <div className="flex flex-wrap items-center gap-4 pt-2">
          <Button asChild variant="magnetic" size="lg">
            <Link to={user ? "/dashboard" : "/signup"}>
              {user ? "Go to dashboard" : "Start free"}
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <a href="#how-it-works">See how it works</a>
          </Button>
        </div>
      </Reveal>
    </section>
  );
}
