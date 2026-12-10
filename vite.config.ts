import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

/** The commit this build came from: the analytics `release` and the source-map release version. */
function release() {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'dev'
  }
}

// PostHog EU, reached first-party through /a (vercel.json does the same in production).
const posthogProxy = {
  '/a/static': { target: 'https://eu-assets.i.posthog.com', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/a/, '') },
  '/a/array': { target: 'https://eu-assets.i.posthog.com', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/a/, '') },
  '/a': { target: 'https://eu.i.posthog.com', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/a/, '') },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    // The app's version comes from package.json; patch releases can ship without a changelog entry.
    __APP_VERSION__: JSON.stringify(version),
    __RELEASE__: JSON.stringify(release()),
    // Production sends stats; previews and local builds only with the dev override (see src/lib/analytics/gates.ts).
    __VERCEL_ENV__: JSON.stringify(process.env.VERCEL_ENV ?? ''),
  },
  // Public source maps next to the JS (the repo is public); also uploaded to PostHog for readable errors.
  build: { sourcemap: true },
  server: { proxy: posthogProxy },
  preview: { proxy: posthogProxy },
})
