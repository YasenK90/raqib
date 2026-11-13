import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import * as Sentry from '@sentry/react'
import App from './App.jsx'

// Sentry: no-op without VITE_SENTRY_DSN (local dev, CI). Hidden source maps
// are uploaded by the deploy pipeline when SENTRY_AUTH_TOKEN is present.
if (import.meta.env.VITE_SENTRY_DSN) {
    Sentry.init({
        dsn: import.meta.env.VITE_SENTRY_DSN,
        environment: import.meta.env.MODE,
        release: import.meta.env.VITE_RELEASE || 'dev',
        tracesSampleRate: 0,
    })
    window.Sentry = Sentry
}

// Fonts — self-hosted via @fontsource (CLAUDE.md §2: imports live ONLY here,
// never in index.css — CSS @import ordering with tailwindcss is a trap).
// Subset imports (latin / arabic): the app ships two locales, so pulling the
// cyrillic/greek/vietnamese @font-face blocks was ~100KB of dead CSS.
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-500.css'
import '@fontsource/jetbrains-mono/latin-600.css'
import '@fontsource/jetbrains-mono/latin-700.css'
import '@fontsource/cormorant-garamond/latin-500.css'
import '@fontsource/cormorant-garamond/latin-600.css'
import '@fontsource/cormorant-garamond/latin-500-italic.css'
import '@fontsource/cormorant-garamond/latin-600-italic.css'
// Arabic. Inter, JetBrains Mono and Cormorant carry no Arabic glyphs, so
// without this the whole RTL UI falls through to an arbitrary system face.
// Weights mirror the Latin sans scale (400/500/600) since the [dir="rtl"]
// rules in index.css route both --font-sans and --font-display here.
import '@fontsource/ibm-plex-sans-arabic/arabic-400.css'
import '@fontsource/ibm-plex-sans-arabic/arabic-500.css'
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css'

import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
