import { ShieldAlert, Activity, LockKeyhole, FolderTree } from "lucide-react";
import { SectionHeading } from "@/components/ui/section-heading";
import { DossierGrid, DossierCell } from "@/components/ui/dossier-grid";
import { Reveal } from "@/components/ui/reveal";

const FEATURES = [
  {
    icon: ShieldAlert,
    label: "Defacement detection",
    body: "We baseline every page and flag unauthorized content changes the moment they appear.",
  },
  {
    icon: Activity,
    label: "Uptime monitoring",
    body: "Continuous availability checks catch downtime before your visitors do.",
  },
  {
    icon: LockKeyhole,
    label: "SSL certificate tracking",
    body: "Expiry and validity warnings so a lapsed certificate never surprises you.",
  },
  {
    icon: FolderTree,
    label: "Flexible grouping",
    body: "Group domains by client, department, or environment — or don't group them at all.",
  },
];

export function FeaturesSection() {
  return (
    <section className="px-6 py-24">
      <div className="mx-auto max-w-6xl space-y-10">
        <Reveal>
          <SectionHeading
            as="h2"
            kicker="Capabilities"
            title="Everything you need to keep sites safe"
            sub="One console for defacement, uptime, and SSL — across every domain you manage."
          />
        </Reveal>
        <DossierGrid cols="sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <DossierCell key={feature.label}>
                <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
                <p className="mt-4 font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-badge) text-foreground">
                  {feature.label}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{feature.body}</p>
              </DossierCell>
            );
          })}
        </DossierGrid>
      </div>
    </section>
  );
}
