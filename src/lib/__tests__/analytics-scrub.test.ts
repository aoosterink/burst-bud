import { afterEach, describe, expect, it } from 'vitest';
import { forgetNames, rememberNames, scrub } from '../analytics/scrub';
import { clean, sanitizeEvent } from '../analytics/sanitize';
import { checkEvent } from '../analytics/leakRules';

// Canary data, shaped like the test shoot from scripts/make-test-folder.mjs with CANARY=1.
const ROOT = 'CANARY_shoot';
const PATHS = ['CANARY_Morning/CANARY_IMG_0845.JPG', 'CANARY_Morning/CANARY_Jump line/CANARY_IMG_0870.JPG', 'CANARY_Afternoon/CANARY_MVI_0957.MOV', 'CANARY_Afternoon/CANARY_Lift 2/CANARY_IMG_0912.CR2'];

afterEach(() => forgetNames());

describe('scrub()', () => {
  it('replaces every name seen, any case', () => {
    rememberNames(PATHS, ROOT);
    const s = scrub('could not read canary_img_0845 in CANARY_Jump line of CANARY_shoot');
    expect(s).not.toMatch(/canary/i);
  });

  it('replaces media file names and paths it was never told about', () => {
    expect(scrub('Failed to read DSC_0001.ARW')).toBe('Failed to read <file>');
    expect(scrub('NotFoundError at /Users/alec/Pictures/Shoot/x')).toBe('NotFoundError at <path>');
    expect(scrub('C:\\Users\\alec\\Pictures\\x')).not.toMatch(/alec/);
    expect(scrub('in Pictures/Surf/Day 1')).toBe('in <path> 1');
    expect(scrub('a photo.heic and clip.mp4')).toBe('a <file> and <file>');
  });

  it('leaves URLs, versions and ordinary messages alone', () => {
    const frame = 'at fn (https://burst-bud.vercel.app/assets/index-abc123.js:1:234)';
    expect(scrub(frame)).toBe(frame);
    expect(scrub('Loading the last session timed out after 4000ms')).toBe('Loading the last session timed out after 4000ms');
    expect(scrub('NotAllowedError: The request is not allowed by the user agent')).toBe('NotAllowedError: The request is not allowed by the user agent');
  });

  it('ignores names too short to replace safely', () => {
    rememberNames(['a/b/IMG_1.JPG']);
    expect(scrub('a bad b')).toBe('a bad b');
  });
});

describe('before_send allowlist', () => {
  it('drops events and properties that are not in the catalogue, and person properties', () => {
    expect(sanitizeEvent({ event: '$autocapture', properties: { $el_text: 'IMG_0845.JPG' } })).toBeNull();
    expect(sanitizeEvent({ event: 'made_up', properties: {} })).toBeNull();
    const out = sanitizeEvent({ event: 'shoot_opening', properties: { route: 'upload', extra: { name: ROOT }, rootName: ROOT, $el_text: 'x' }, $set: { email: 'a@b.c' } })!;
    expect(out.properties).toEqual({ route: 'upload' });
    expect(out.$set).toBeUndefined();
  });

  it('drops File and folder-handle objects, Dates and other non-plain values', () => {
    const file = new File(['x'], 'CANARY_IMG_0845.JPG');
    const handle = Object.create({ kind: 'directory', name: 'CANARY_shoot' });
    expect(clean({ a: file, b: handle, c: new Date(), d: [file, 1], e: () => 1, f: 'ok' })).toEqual({ d: [1], f: 'ok' });
  });

  it('scrubs exception values and stack frames, keeps the app’s own script URLs', () => {
    rememberNames(PATHS, ROOT);
    const out = sanitizeEvent(
      {
        event: '$exception',
        properties: {
          $exception_list: [
            {
              type: 'Error',
              value: 'could not rotate CANARY_IMG_0845.JPG',
              mechanism: { type: 'generic', handled: true, synthetic: false, source: 'CANARY_shoot' },
              stacktrace: {
                type: 'raw',
                frames: [
                  { filename: 'https://burst-bud.vercel.app/assets/index-abc.js', function: 'rotateFile', lineno: 1, colno: 2, in_app: true, vars: { name: 'CANARY_IMG_0845.JPG' } },
                  { filename: 'file:///Users/alec/CANARY_shoot/CANARY_Morning/x.js', function: 'walk', lineno: 3, colno: 4 },
                ],
              },
              extra: { handle: 'CANARY_shoot' },
            },
          ],
          $exception_fingerprint: 'handled:rotate',
          failure_kind: 'handled',
          phase: 'save',
          extra: { file: 'CANARY_IMG_0845.JPG' },
        },
      },
      'https://burst-bud.vercel.app',
    )!;
    expect(JSON.stringify(out)).not.toMatch(/canary/i);
    expect(checkEvent(out)).toEqual([]);
    const ex = (out.properties.$exception_list as Array<{ stacktrace: { frames: Array<Record<string, unknown>> } }>)[0];
    expect(ex.stacktrace.frames[0]).toEqual({ filename: 'https://burst-bud.vercel.app/assets/index-abc.js', function: 'rotateFile', lineno: 1, colno: 2, in_app: true });
  });
});

describe('leak rules', () => {
  it('catch canaries, shapes and unknown names', () => {
    expect(checkEvent({ event: 'page_loaded', properties: { theme: 'dark' } })).toEqual([]);
    expect(checkEvent({ event: 'page_loaded', properties: { theme: 'CANARY_x' } }).length).toBeGreaterThan(0);
    expect(checkEvent({ event: 'page_loaded', properties: { theme: 'IMG_1.jpg' } }).length).toBeGreaterThan(0);
    expect(checkEvent({ event: 'page_loaded', properties: { theme: '/Users/a/b' } }).length).toBeGreaterThan(0);
    expect(checkEvent({ event: 'page_loaded', properties: { theme: '192.168.1.20' } }).length).toBeGreaterThan(0);
    expect(checkEvent({ event: 'page_loaded', properties: { made_up: 1 } }).length).toBeGreaterThan(0);
    expect(checkEvent({ event: 'action_summary', properties: { actions: { 'keep·stage·key:Space': { count: 1, first_at_s: 2 } } } })).toEqual([]);
    expect(checkEvent({ event: 'action_summary', properties: { actions: { 'dev_panel·stage·click': { count: 1, first_at_s: 2 } } } }).length).toBeGreaterThan(0);
  });
});
