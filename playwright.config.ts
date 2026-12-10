import { defineConfig, devices } from '@playwright/test';

/**
 * The analytics smoke test (e2e/smoke.pw.ts): a production build with a fake PostHog key, served
 * by `vite preview`. Events go to /a as in production, and the preview server's /a proxy hands them
 * to a stand-in server the test runs on port 4319: nothing leaves the machine.
 * Run with `npm run test:smoke` (needs `npx playwright install chromium` and ffmpeg).
 */
const PORT = 4317;

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.pw.ts',
  timeout: 180_000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${PORT}`, acceptDownloads: true, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chromium',
      // No host resolves but localhost: nothing the app does can reach the internet.
      use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] } },
    },
  ],
  webServer: {
    command: `npx vite build --outDir dist-smoke --emptyOutDir && npx vite preview --outDir dist-smoke --port ${PORT} --strictPort`,
    // Events go to /a as in production; the preview server's /a proxy hands them to the test's stand-in.
    env: { VITE_POSTHOG_KEY: 'phc_smoke_test_not_a_real_key', ANALYTICS_PROXY_TARGET: 'http://localhost:4319' },
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
