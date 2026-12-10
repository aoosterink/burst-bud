import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANALYTICS_STORAGE_KEYS, checkEvent, type SentEvent } from '../analytics/leakRules';

/*
 * The analytics module end to end, with PostHog replaced by a stand-in that runs the real
 * before_send and records what would have gone out. Canary names go in; the four rules check
 * everything that comes out.
 */

interface Fake {
  inits: number;
  sent: SentEvent[];
  config?: { before_send: (cr: unknown) => SentEvent | null };
}
const fake = (): Fake => (globalThis as unknown as { __ph: Fake }).__ph;

vi.mock('posthog-js/dist/web-vitals', () => ({}));
vi.mock('posthog-js', () => {
  const g = globalThis as unknown as { __ph: Fake };
  const send = (event: string, properties: Record<string, unknown>) => {
    // What posthog-js adds by itself.
    const system = { token: 'phc_test', distinct_id: '$posthog_cookieless', $lib: 'web', $current_url: 'http://localhost/?analytics=on', $browser: 'Chrome', $raw_user_agent: 'Mozilla/5.0 (X11) Chrome/120.0.0.0', $timezone: 'America/Argentina/Buenos_Aires' };
    const out = g.__ph.config!.before_send({ uuid: 'u', event, properties: { ...system, ...properties }, $set: { $os: 'x' } });
    if (out) g.__ph.sent.push(out);
  };
  const frames = (stack = '') =>
    stack.split('\n').flatMap((l) => {
      const m = l.match(/at (\S+) \((.+):(\d+):(\d+)\)/);
      return m ? [{ function: m[1], filename: m[2], lineno: +m[3], colno: +m[4], platform: 'web:javascript', in_app: true }] : [];
    });
  return {
    default: {
      init: (_key: string, config: Fake['config']) => {
        g.__ph.inits++;
        g.__ph.config = config;
      },
      capture: (event: string, props: Record<string, unknown>) => send(event, props),
      captureException: (err: Error, props: Record<string, unknown>) =>
        send('$exception', {
          $exception_list: [{ type: err.name, value: err.message, mechanism: { type: 'generic', handled: true }, stacktrace: { type: 'raw', frames: frames(err.stack) } }],
          $exception_level: 'error',
          ...props,
        }),
    },
  };
});

const ROOT = 'CANARY_shoot';
const PATHS = ['CANARY_Morning/CANARY_IMG_0845.JPG', 'CANARY_Morning/CANARY_Jump line/CANARY_IMG_0870.JPG', 'CANARY_Afternoon/CANARY_MVI_0957.MOV'];

let store: Map<string, string>;
let writes: Set<string>;
let win: EventTarget & Record<string, unknown>;

function stubBrowser({ search = '?analytics=on', gpc = false } = {}) {
  store = new Map();
  writes = new Set();
  const localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => (writes.add(k), store.set(k, String(v))),
    removeItem: (k: string) => void store.delete(k),
  };
  const location = { search, hostname: 'localhost', origin: 'http://localhost' };
  win = Object.assign(new EventTarget(), { location, localStorage }) as unknown as typeof win;
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible', fullscreenEnabled: true });
  vi.stubGlobal('window', win);
  vi.stubGlobal('location', location);
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { globalPrivacyControl: gpc, hardwareConcurrency: 10, storage: { getDirectory: () => {} } });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('devicePixelRatio', 2);
}

beforeEach(() => {
  (globalThis as unknown as { __ph: Fake }).__ph = { inits: 0, sent: [] };
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['setInterval'] });
  vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('analytics module', () => {
  it('sends the funnel, actions and failures, and nothing in them breaks the four rules', async () => {
    stubBrowser();
    store.set('burst:last-visit', '2026-12-01');
    const a = await import('../analytics');
    const { TimeoutError } = await import('../timeout');
    a.initAnalytics();
    a.rememberNames(PATHS, ROOT);

    a.shootOpening('upload', { picker_blocked: true });
    const photo = (n: number) => ({ id: `${ROOT}/CANARY_IMG_084${n}.JPG`, kind: 'photo' as const, name: `CANARY_IMG_084${n}.JPG`, folder: 'CANARY_Morning', file: new File(['xx'], `CANARY_IMG_084${n}.JPG`), time: 1_700_000_000_000 + n * 100, exifTime: true, camera: 'Test Burst Cam', width: 6000, height: 4000 });
    const shoot = [photo(1), photo(2), photo(3)];
    a.shootScanned(shoot, { exts: ['jpg', 'jpg', 'jpg'], skipped: { txt: 1 } }, true, 1000);
    a.shootOpened(shoot, 1000, 3);
    a.shootOpened(shoot, 1000, 3); // StrictMode: once per Shoot
    a.importTiming(true);
    a.localCopyDone(true);
    a.act('keep', 'stage', 'key:Space');
    a.act('gap_typed', 'topbar', 'key:Enter', { from_ms: 1000, to_ms: 1500 });
    a.seek('hold-slide', 3, {});
    a.preview('sc:keep');
    // A File where a value should be: dropped, never serialised.
    a.track('save_started', { mode: 'zip', zip_parts: new File(['x'], 'CANARY_IMG_0845.JPG') });

    const leaky = new Error('could not copy /Users/alec/CANARY_shoot/CANARY_Morning/CANARY_IMG_0845.JPG');
    leaky.stack = `Error: could not copy CANARY_IMG_0845.JPG\n    at copyToLocal (http://localhost/assets/index.js:1:200)\n    at walk (file:///Users/alec/CANARY_shoot/x.js:2:3)`;
    a.report(leaky, { message: 'Local copy failed', fingerprint: 'local-copy' });
    a.report(leaky, { message: 'Local copy failed', fingerprint: 'local-copy' }); // same fingerprint: counted, not sent
    a.report(new TimeoutError('Loading the last session', 4000), { message: 'Loading the last session timed out', fingerprint: 'session-load' });
    a.reportCrash(new TypeError('Cannot read CANARY_Jump line'));

    win.dispatchEvent(new Event('pagehide'));

    const sent = fake().sent;
    const names = sent.map((e) => e.event);
    expect(names.filter((n) => n === 'shoot_opened')).toHaveLength(1);
    expect(sent.find((e) => e.event === 'shoot_scanned')!.properties).toMatchObject({ photos: 3, bursts: 1, cameras: { 'Test Burst Cam': 3 }, skipped_counts: { txt: 1 }, frame_interval_median_ms: 100 });
    expect(sent.find((e) => e.event === 'timing_import')!.properties).toMatchObject({ route: 'upload', files_total: 3, local_copy_ms: expect.any(Number) });
    expect(names).toEqual(expect.arrayContaining(['page_loaded', 'shoot_opening', 'shoot_scanned', 'shoot_opened', 'timing_import', 'first_keep', 'first_review', 'save_started', '$exception', 'action_summary']));
    for (const e of sent) expect(checkEvent(e), e.event).toEqual([]);
    expect(JSON.stringify(sent)).not.toMatch(/canary/i);

    const loaded = sent.find((e) => e.event === 'page_loaded')!;
    expect(loaded.properties).toMatchObject({ days_since_last_visit: '8-14', environment: 'dev', app_version: expect.any(String), cpu_cores: 10, dpr: 2, fs_access: false });
    expect(sent.find((e) => e.event === 'save_started')!.properties).not.toHaveProperty('zip_parts');

    const failures = sent.filter((e) => e.event === '$exception');
    expect(failures.map((e) => [e.properties.failure_kind, e.properties.$exception_fingerprint])).toEqual([
      ['handled', 'handled:local-copy'],
      ['hang', 'hang:session-load'],
      ['crash', expect.stringMatching(/^crash:TypeError:/)],
    ]);
    expect(failures[0].properties.phase).toBe('review');

    const last = sent.filter((e) => e.event === 'action_summary').at(-1)!;
    expect(last.properties).toMatchObject({
      visit_end: 'closed-unsaved',
      failures_dropped: 1,
      actions: { 'keep·stage·key:Space': { count: 1 }, 'gap_typed·topbar·key:Enter': { from_ms: 1000, to_ms: 1500 } },
      seek: { 'hold-slide': { gestures: 1, frames: 3 } },
      previews: { 'sc:keep': 1 },
    });
    expect(last.properties.visit_id).toBe(loaded.properties.visit_id);

    // Storage: only the date of this visit.
    expect([...writes].every((k) => ANALYTICS_STORAGE_KEYS.includes(k))).toBe(true);
    expect(store.get('burst:last-visit')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('stops at once when the switch goes off, and forgets the last visit', async () => {
    stubBrowser();
    const a = await import('../analytics');
    const { setSetting } = await import('../settings');
    a.initAnalytics();
    const before = fake().sent.length;
    setSetting('shareStats', false);
    expect(store.has('burst:last-visit')).toBe(false);
    a.track('shoot_opening', { route: 'picker' });
    a.reportCrash(new Error('x'));
    expect(fake().sent.length).toBe(before);
    expect([...writes].every((k) => ANALYTICS_STORAGE_KEYS.includes(k))).toBe(true);
  });

  it('sends nothing with Global Privacy Control, and deletes the last visit', async () => {
    stubBrowser({ gpc: true });
    store.set('burst:last-visit', '2026-12-01');
    const a = await import('../analytics');
    a.initAnalytics();
    a.track('shoot_opening', { route: 'picker' });
    expect(fake().inits).toBe(0);
    expect(fake().sent).toEqual([]);
    expect(store.has('burst:last-visit')).toBe(false);
  });

  it('sends nothing from localhost without the override, or without a key', async () => {
    stubBrowser({ search: '' });
    let a = await import('../analytics');
    a.initAnalytics();
    expect(fake().inits).toBe(0);

    vi.resetModules();
    vi.stubEnv('VITE_POSTHOG_KEY', '');
    stubBrowser();
    a = await import('../analytics');
    a.initAnalytics();
    a.act('keep', 'stage');
    expect(fake().inits).toBe(0);
    expect(fake().sent).toEqual([]);
    expect(writes.size).toBe(0);
  });
});
