# Raqib — Frontend

The React single-page app for **Raqib**, a defacement, uptime, and SSL monitoring
platform for web agencies. This package is the operator console: dashboards, domain and
incident views, alert settings, billing, an admin area, the public status pages, and the
marketing landing page.

It talks to the Express API in the repository root. For the backend, database, worker,
and deployment, see the [root README](../README.md).

## Stack

- **Build**: Vite 7
- **UI**: React 19, React Router 7, Tailwind CSS v4, shadcn/ui on Radix primitives
- **Charts**: Recharts
- **Tests**: Vitest + Testing Library
- **Design system**: the BT6 "dossier" register — deep-navy surfaces, gold accent, mono
  kickers, 1px rules. Tokens live in `src/index.css`.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Vite dev server (proxies API calls to the backend) |
| `npm run build` | Production build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | ESLint |
| `npm test` | Vitest (single run) |
| `npm run test:watch` | Vitest watch mode |

## Development

```bash
npm install
npm run dev
```

The dev server expects the API at the URL configured in `.env.local` (see the root
`.env.example`). Start the backend and worker from the repository root with
`npm run dev` and `npm run worker`.

## Internationalization

The app is fully bilingual (English / Arabic) with `dir`/`lang` switching and logical CSS
properties. Every user-visible string goes through `t()`; catalogs live in
`src/i18n/catalogs/`. A test fails the build if user-visible copy bypasses `t()`.

## Structure

```
src/
├── pages/            # app pages, admin, landing, status pages
├── components/ui/    # Dossier design system
├── components/       # incidents, settings, layout, shared
├── contexts/         # AuthContext, LocaleContext, ThemeContext
├── i18n/catalogs/    # en / ar
└── test/             # Vitest suites
```
