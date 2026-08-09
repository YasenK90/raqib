import { SectionHeading } from "@/components/ui/section-heading";
import { DossierGrid, DossierCell } from "@/components/ui/dossier-grid";
import { Reveal } from "@/components/ui/reveal";

const STEPS = [
  {
    num: "01",
    label: "Add your domains",
    body: "Point Sentinel at the sites you manage — one at a time or in bulk.",
  },
  {
    num: "02",
    label: "We watch, automatically",
    body: "Every domain is checked on a schedule from 30 seconds to 5 minutes, depending on your plan.",
  },
  {
    num: "03",
    label: "You get instant alerts",
    body: "Defacement, downtime, or an expiring certificate — you hear about it the moment it happens.",
  },
];

export function HowItWorksSection() {
  return (
    <section id="how-it-works" className="scroll-mt-20 px-6 py-24">
      <div className="mx-auto max-w-6xl space-y-10">
        <Reveal>
          <SectionHeading
            as="h2"
            kicker="Workflow"
            title="Live in three steps"
            sub="No agents to install, no scripts to maintain. Add a domain and you're monitored."
          />
        </Reveal>
        <DossierGrid cols="sm:grid-cols-3">
          {STEPS.map(({ num, label, body }) => (
            <DossierCell key={num}>
              <p className="font-mono text-3xl font-semibold text-primary">{num}</p>
              <p className="mt-4 font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-badge) text-foreground">
                {label}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </DossierCell>
          ))}
        </DossierGrid>
      </div>
    </section>
  );
}
