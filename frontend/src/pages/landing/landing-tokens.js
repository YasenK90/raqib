// Landing-page decoration classes, split out of landing-shared.jsx because
// react-refresh needs component files to export only components.
//
// Copied verbatim from auth-shell.jsx (do NOT import from that file — keep it untouched).
export const glowBg =
  "bg-[radial-gradient(ellipse_55%_50%_at_65%_35%,var(--gold-wash),transparent),radial-gradient(ellipse_40%_60%_at_15%_80%,var(--steel-wash),transparent)]";

export const secFade =
  "before:pointer-events-none before:absolute before:inset-x-0 before:bottom-0 before:h-[120px] before:bg-gradient-to-b before:from-transparent before:to-background";
