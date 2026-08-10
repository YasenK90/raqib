import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
      // Context files co-locate provider + hook by design (standard React pattern)
      'react-refresh/only-export-components': ['warn', { allowExportNames: ['useAuth'] }],
    },
  },
  {
    // AuthContext and similar non-component exports
    files: ['src/contexts/**/*.jsx'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
  {
    // Build config runs in Node, not the browser: process.env and node:* are
    // legitimate here. Without this the shared browser-globals block reports
    // `process` as undefined in vite.config.js.
    files: ['*.config.js'],
    languageOptions: {
      globals: globals.node,
    },
  },
])
