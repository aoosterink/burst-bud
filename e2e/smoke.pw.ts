import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { checkEvent, checkStorage, type SentEvent } from '../src/lib/analytics/leakRules.ts';

/**
 * The analytics smoke test: one whole Visit over a shoot whose every folder and file name starts
 * with CANARY_. It takes the upload route (no folder picker), browser storage that never answers
 * (a forced hang) and a forced crash, then checks everything that would have been sent against the
 * four rules in leakRules.ts. Fails on any CANARY_ name, path or IP, and on any request that would
 * leave the machine.
 */

/** The stand-in's port: playwright.config.ts points the preview server's /a proxy here. */
const INGEST_PORT = 4319;

/** A PostHog request body: gzip, base64 form data or plain JSON; one event or a batch. */
function decode(url: URL, buf: Buffer): { raw: string; events: SentEvent[] } {
  if (!buf.length) return { raw: url.toString(), events: [] };
  let text = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf).toString('utf8') : buf.toString('utf8');
  if (text.startsWith('data=')) text = Buffer.from(decodeURIComponent(text.slice(5)), 'base64').toString('utf8');
  const parsed = JSON.parse(text);
  const list: Array<{ event: string; properties?: Record<string, unknown> }> = Array.isArray(parsed) ? parsed : (parsed.batch ?? [parsed]);
  return { raw: `${url}\n${text}`, events: list.map((e) => ({ event: e.event, properties: e.properties ?? {} })) };
}

test('a Visit sends only allowlisted events, with no names in them', async ({ page, context }) => {
  const tmp = mkdtempSync(join(tmpdir(), 'burst-smoke-'));
  const shoot = join(tmp, 'CANARY_shoot');
  execFileSync('node', ['scripts/make-test-folder.mjs', shoot], { env: { ...process.env, CANARY: '1' }, stdio: 'inherit' });

  // A stand-in for PostHog on this machine: real requests, beacons included (Playwright can't
  // intercept a beacon sent while the page unloads).
  const sent: SentEvent[] = [];
  const raws: string[] = [];
  const ingest = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (req.method === 'POST') {
        const d = decode(new URL(req.url ?? '/', `http://localhost:${INGEST_PORT}`), Buffer.concat(chunks));
        raws.push(d.raw);
        sent.push(...d.events);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":1}');
    });
  });
  await new Promise<void>((r) => ingest.listen(INGEST_PORT, 'localhost', r));
  expect((ingest.address() as AddressInfo).port).toBe(INGEST_PORT);

  // Nothing may leave the machine: the browser resolves no host but localhost (playwright.config.ts),
  // and every request is recorded. The page's web fonts (index.html) are the one expected exception.
  // (No request interception: it would hold up the beacon on pagehide.)
  const FONTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);
  const outside: string[] = [];
  context.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith('http') && url.hostname !== 'localhost' && !FONTS.has(url.hostname)) outside.push(url.hostname);
  });

  await page.addInitScript(() => {
    // The upload route: no File System Access (this also makes saving a ZIP download).
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    delete (Window.prototype as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    // Browser storage that never answers: loading and saving the session must time out.
    IDBFactory.prototype.open = function () {
      return {} as IDBOpenDBRequest;
    };
  });

  await page.goto('/?analytics=on');
  // Boot waits for the session load to time out (4 s), then shows the import screen.
  await expect(page.getByRole('heading', { name: 'Import a folder' })).toBeVisible({ timeout: 20_000 });

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Choose or drop a folder/ }).click();
  await (await chooser).setFiles(shoot);
  await page.getByRole('button', { name: /Open timeline/ }).click();
  await expect(page.locator('.stage canvas')).toBeVisible({ timeout: 20_000 });

  // A few Actions: keep, step, next burst, rotate, overview and back, zoom and fit.
  for (const key of ['Space', 'ArrowRight', 'Shift+ArrowRight', 'ArrowDown', 'k', 'r', 'g', 'g', 'z', 'Escape', 'ArrowUp']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(150);
  }
  await page.getByRole('button', { name: 'Longer gap' }).click();

  // Save the keepers as a ZIP.
  await page.getByRole('button', { name: /Save selection/ }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download ZIP/ }).click();
  await download;
  await page.getByRole('button', { name: 'Done', exact: true }).click();

  // What the app keeps in the browser: no cookies, nothing but its own keys.
  const storage = await page.evaluate(async () => ({
    localStorage: Object.keys(localStorage),
    sessionStorage: Object.keys(sessionStorage),
    indexedDB: (await indexedDB.databases()).map((d) => d.name ?? ''),
  }));
  const cookies = (await context.cookies()).map((c) => c.name);
  expect(checkStorage({ cookies, ...storage })).toEqual([]);

  // A crash, caught by the error boundary.
  await page.evaluate(() => window.dispatchEvent(new Event('burst:test-crash')));
  await expect(page.getByText('Something went wrong')).toBeVisible();

  await expect.poll(() => sent.some((e) => e.event === '$exception' && e.properties.failure_kind === 'crash'), { timeout: 15_000 }).toBe(true);

  // End the Visit: the last Action summary goes out on pagehide.
  await page.goto('about:blank');
  await expect.poll(() => sent.some((e) => e.event === 'action_summary' && e.properties.visit_end), { timeout: 10_000 }).toBe(true);

  // SMOKE_DUMP=<file> keeps what was sent, to look at the real payloads.
  if (process.env.SMOKE_DUMP) writeFileSync(process.env.SMOKE_DUMP, JSON.stringify(sent, null, 1));

  const names = new Set(sent.map((e) => e.event));
  for (const n of ['page_loaded', 'shoot_opening', 'shoot_scanned', 'shoot_opened', 'timing_import', 'timing_first_photo', 'first_keep', 'first_review', 'save_dialog_opened', 'save_started', 'save_finished', 'timing_save', '$exception', 'action_summary'])
    expect([...names], n).toContain(n);

  const opening = sent.find((e) => e.event === 'shoot_opening')!;
  expect(opening.properties).toMatchObject({ route: 'upload', picker_blocked: false, environment: 'dev' });
  const scanned = sent.find((e) => e.event === 'shoot_scanned')!;
  // The test shoot at the 1.0 s gap: 11 bursts (see scripts/make-test-folder.mjs), one of them the
  // no-EXIF "No date" group, which the profile leaves out; 8–20 fps.
  expect(scanned.properties).toMatchObject({ photos: 170, videos: 2, bursts: 10, raw_jpg_pairs: 1, cameras: { 'Test Burst Cam': expect.any(Number) }, skipped_counts: { txt: 2, xmp: 1 } });
  expect(scanned.properties.frame_interval_median_ms).toBeGreaterThan(0);
  const failures = sent.filter((e) => e.event === '$exception').map((e) => e.properties.$exception_fingerprint);
  expect(failures).toEqual(expect.arrayContaining(['hang:session-load', 'hang:session-save', expect.stringMatching(/^crash:/)]));

  for (const e of sent) expect(checkEvent(e), `${e.event}: ${JSON.stringify(e.properties).slice(0, 400)}`).toEqual([]);
  expect(raws.join('\n')).not.toMatch(/canary/i);
  expect(outside).toEqual([]);

  ingest.close();
  rmSync(tmp, { recursive: true, force: true });
});
