import { Link } from "react-router-dom";
import { Shield, Zap, Crown, Check } from "lucide-react";
import { SectionHeading } from "@/components/ui/section-heading";
import { DossierGrid, DossierCell } from "@/components/ui/dossier-grid";
import { Reveal } from "@/components/ui/reveal";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Facts mirror PLAN_FEATURES in Billing.jsx. Prices are static labels — the
// public page makes no api.billing.plans() call.
const PLANS = [
  {
    icon: Shield,
    label: "Starter",
    price: "Starts free",
    featured: false,
    features: [
      "Up to 10 monitored domains",
      "5-minute check intervals",
      "Uptime & defacement detection",
      "SSL certificate monitoring",
    ],
  },
  {
    icon: Zap,
    label: "Professional",
    price: "For growing agencies",
    featured: true,
    features: [
      "Up to 50 monitored domains",
      "1-minute check intervals",
      "WhatsApp alerts",
      "Weekly PDF reports",
    ],
  },
  {
    icon: Crown,
    label: "Enterprise",
    price: "For large portfolios",
    featured: false,
    features: [
      "Up to 200 monitored domains",
      "30-second check intervals",
      "Priority support",
      "Everything in Professional",
    ],
  },
];

export function PricingSection() {
  return (
    <section className="px-6 py-24">
      <div className="mx-auto max-w-6xl space-y-10">
        <Reveal>
          <SectionHeading
            as="h2"
            kicker="Plans"
            title="Pricing that scales with your portfolio"
            sub="Start free and upgrade as you take on more clients. See full pricing after you sign up."
          />
        </Reveal>
        <DossierGrid cols="sm:grid-cols-3">
          {PLANS.map((plan) => {
            const Icon = plan.icon;
            return (
              <DossierCell
                key={plan.label}
                className={cn(
                  "flex flex-col",
                  plan.featured &&
                    "border-t-2 border-t-transparent [border-image:linear-gradient(90deg,var(--primary),transparent)_1]"
                )}
              >
                <div className="flex items-center gap-2">
                  <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
                  <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.15em] text-foreground">
                    {plan.label}
                  </p>
                </div>
                <p className="mt-4 font-display text-2xl font-medium text-foreground">{plan.price}</p>
                <ul className="mt-6 flex-1 space-y-3">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm text-muted-foreground">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                <Button asChild variant={plan.featured ? "default" : "outline"} className="mt-8 w-full">
                  <Link to="/signup">Start free</Link>
                </Button>
              </DossierCell>
            );
          })}
        </DossierGrid>
        <p className="text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link to="/billing" className="font-medium text-primary hover:text-foreground">
            See full pricing
          </Link>
        </p>
      </div>
    </section>
  );
}
