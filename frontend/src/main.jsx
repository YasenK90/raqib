import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'

// Fonts — self-hosted via @fontsource (CLAUDE.md §2: imports live ONLY here,
// never in index.css — CSS @import ordering with tailwindcss is a trap)
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import '@fontsource/jetbrains-mono/600.css'
import '@fontsource/jetbrains-mono/700.css'
import '@fontsource/cormorant-garamond/500.css'
import '@fontsource/cormorant-garamond/600.css'
import '@fontsource/cormorant-garamond/500-italic.css'
import '@fontsource/cormorant-garamond/600-italic.css'
// Arabic. Inter, JetBrains Mono and Cormorant carry no Arabic glyphs, so
// without this the whole RTL UI falls through to an arbitrary system face.
// Weights mirror the Latin sans scale (400/500/600) since the [dir="rtl"]
// rules in index.css route both --font-sans and --font-display here.
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/500.css'
import '@fontsource/ibm-plex-sans-arabic/600.css'

import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
