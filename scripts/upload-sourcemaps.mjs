// After `vite build`: give each bundle a chunk ID and upload the source maps to PostHog error
// tracking, so failure reports show readable stack traces. The release is the commit SHA.
//
// Runs only when HOG_PERSONAL_API_KEY and HOG_PROJECT_ID are set (Vercel env vars); without them
// the build skips it. When they are set, a failed upload fails the build: a version without
// readable errors shouldn't ship. Vercel doesn't serve the .map files publicly (they return 403).
import { execFileSync } from 'node:child_process';

const { HOG_PERSONAL_API_KEY, HOG_PROJECT_ID } = process.env;
if (!HOG_PERSONAL_API_KEY && !HOG_PROJECT_ID) {
  console.log('[sourcemaps] HOG_PERSONAL_API_KEY / HOG_PROJECT_ID not set: skipping the upload to PostHog.');
  process.exit(0);
}
if (!HOG_PERSONAL_API_KEY || !HOG_PROJECT_ID) {
  console.error('[sourcemaps] Set both HOG_PERSONAL_API_KEY and HOG_PROJECT_ID (or neither).');
  process.exit(1);
}

const version = process.env.VERCEL_GIT_COMMIT_SHA || execFileSync('git', ['rev-parse', 'HEAD']).toString().trim();
const env = { ...process.env, HOG_HOST: process.env.HOG_HOST || 'https://eu.posthog.com', HOG_NO_TELEMETRY: '1', HOG_OUTPUT: 'text' };
const release = ['--release-name', 'burst-bud', '--release-version', version];
const hog = (...args) => execFileSync('npx', ['--no-install', 'hog', 'error-tracking', ...args], { stdio: 'inherit', env });

try {
  hog('inject', 'dist', ...release);
  hog('upload', 'dist', ...release);
  console.log(`[sourcemaps] Uploaded for release ${version}.`);
} catch {
  console.error('[sourcemaps] Upload to PostHog failed: failing the build.');
  process.exit(1);
}
