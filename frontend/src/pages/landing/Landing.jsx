import { cn } from "@/lib/utils";
import { glowBg, secFade } from "./landing-tokens";
import { LandingNav } from "./LandingNav";
import { HeroSection } from "./HeroSection";
import { FeaturesSection } from "./FeaturesSection";
import { HowItWorksSection } from "./HowItWorksSection";
import { PricingSection } from "./PricingSection";
import { LandingFooter } from "./LandingFooter";

// Public marketing landing (spec 2026-07-26). Rendered OUTSIDE ProtectedRoute
// and Layout, like the auth pages. Editorial register: glow radials + bottom fade.
export function Landing() {
  return (
    <div className={cn("relative min-h-screen bg-background", glowBg, secFade)}>
      <LandingNav />
      <main className="pt-16">
        <HeroSection />
        <FeaturesSection />
        <HowItWorksSection />
        <PricingSection />
      </main>
      <LandingFooter />
    </div>
  );
}
