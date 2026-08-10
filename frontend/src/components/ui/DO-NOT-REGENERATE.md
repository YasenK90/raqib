# DO-NOT-REGENERATE — Dossier Restyle Protocol

The shadcn-generated files in this directory have been **edited in place** to the
Sentinel "dossier" design language (see `CLAUDE.md` → Design Language §4).
They are OUR component recipes now — shadcn was the scaffolding, not a live dependency.

## Rule

**NEVER re-run `npx shadcn add <name>` on any file listed below.**
The CLI will silently clobber the dossier restyle.
New components may be added via the CLI — then immediately restyle them per
`CLAUDE.md` §4 and add them to this list.

**NEVER hardcode `tracking-[…em]`.** Letterspacing severs the cursive joins
between Arabic letters, turning words into disconnected glyphs. All four
dossier tracking values live as CSS variables in `index.css` so the
`[dir="rtl"]` block can zero them in one place:

| Use | Variable |
|---|---|
| Kickers, section labels | `tracking-(--tracking-kicker)` |
| Table headers | `tracking-(--tracking-header)` |
| Badges, chips | `tracking-(--tracking-badge)` |
| Buttons, tabs, nav | `tracking-(--tracking-button)` |

Use the Tailwind v4 parenthesis form, `tracking-(--var)`. The older
`tracking-[var(--x)]` also compiles — both emit `letter-spacing:var(--x)`,
verified against a real build — but the parenthesis form is the v4 idiom and is
what the rest of this directory uses, so keep it consistent.
`src/test/i18n-policy.test.js` enforces that every tracking utility resolves to
one of the four variables above.

## Restyled files and their deviations from stock shadcn

| File | Dossier deviations |
|---|---|
| `button.jsx` | base: `rounded-[2px] font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-button) transition-all duration-300`; default: gold + `border-primary/80` + hover glow `shadow-[0_4px_24px_var(--gold-dim)]`; new `magnetic` variant (ctaPulse pseudo-element); outline = BT6 btn-g; link = status-info, non-uppercase; lg = `px-9 py-[17px]` |
| `card.jsx` | `rounded-none border-border shadow-none` + cva `variant="dossier"` (gold gradient top rule via border-image) + CardTitle = `font-display text-2xl font-medium` |
| `badge.jsx` | base: sharp 2px, mono 11px uppercase; new variants `success`/`warning`/`info`/`down`/`pending` (text + 60%-alpha border + 10%-alpha fill, never solid except destructive) |
| `input.jsx` | `rounded-[2px]`, `font-mono text-sm`, `focus-visible:ring-2 ring-offset-0` |
| `textarea.jsx` | `rounded-[2px]`, `font-sans text-sm`, `focus-visible:ring-2 ring-offset-0` |
| `table.jsx` | TableHead = kicker-style mono 11px uppercase `tracking-(--tracking-header)`; rows `border-border`, hover `bg-accent/60`, selected `bg-[hsl(var(--royal-fill))]` |
| `tabs.jsx` | underline-tab pattern: transparent list + bottom border; active trigger = gold text + `shadow-[inset_0_-2px_0_var(--color-primary)]`; triggers mono uppercase 11px || `dialog.jsx` | `rounded-none border-border bg-popover shadow-none`; DialogTitle = `font-display text-2xl font-medium`; close button `rounded-[2px]` |
| `sheet.jsx` | `border-border bg-popover shadow-none`; side-variant borders; SheetTitle = `font-display text-2xl font-medium`; close `rounded-[2px]` |
| `alert.jsx` | `rounded-none border border-l-2`, variants default/destructive/warning/success/info keyed by 2px left rule; AlertTitle mono uppercase 11px |
| `toggle.jsx` | `rounded-none`, mono uppercase 11px; `data-[state=on]:bg-primary` gold on-state |
| `toggle-group.jsx` | segmented dossier control: `gap-px border border-border bg-border` (1px separators); items `bg-card` with gold on-state |
| `sonner.jsx` | hardcoded `theme="dark"` (no next-themes in this app); rounded-none, mono title, variant left-rules (healthy/info/warning/destructive); lucide icons recolored to status tokens |
| `dropdown-menu.jsx` | all `rounded-md`/`rounded-sm` → `rounded-[2px]` |
| `select.jsx` | all `rounded-md`/`rounded-sm` → `rounded-[2px]` |
| `tooltip.jsx` | `rounded-md` → `rounded-[2px]` |
| `skeleton.jsx` | `rounded-md` → `rounded-[2px]` |

## Files NOT restyled (stock, acceptable as-is)

`avatar.jsx`, `label.jsx`, `scroll-area.jsx`, `separator.jsx` — no radius/shadow/typography conflicts with the dossier language.

## Adding a new shadcn component

1. `npx shadcn add <name>`
2. Apply `CLAUDE.md` §4 policy: sharp radius (`rounded-none` for surfaces, `rounded-[2px]` for interactive), no elevation shadows, mono for labels/headers, gold focus rings (`ring-2`), token-only colors.
3. Append a row to the table above.
4. Export only components from the `.jsx` file. `react-refresh/only-export-components`
   flags a component file that also exports a cva variants object or a hook, and
   the rule is right — a non-component export defeats HMR for the whole module.
   If another file needs the variants, put them in a sibling `*-variants.js`
   (see `toggle-variants.js`); if nothing else needs them, just don't export them.
