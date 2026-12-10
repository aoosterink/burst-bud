import { describe, expect, it } from 'vitest';
import { daysBucket, round2 } from '../analytics/round';
import { computeGate, type GateInput } from '../analytics/gates';
import { keyLabel } from '../analytics/input';
import { ActionSummary } from '../analytics/summary';
import { cameraName, shootProfile } from '../analytics/profile';
import type { MediaItem } from '../types';

describe('analytics: rounding', () => {
  it('rounds every count and size to 2 significant figures', () => {
    expect(round2(37)).toBe(37);
    expect(round2(1234)).toBe(1200);
    expect(round2(4.37e9)).toBe(4.4e9);
    expect(round2(0.137)).toBe(0.14);
    expect(round2(5)).toBe(5);
    expect(round2(0)).toBe(0);
    expect(round2(-1234)).toBe(-1200);
    expect(round2(Number.NaN)).toBe(0);
  });

  it('buckets the days since the last visit, from a date only', () => {
    const today = '2026-12-10';
    expect(daysBucket(null, today)).toBe('first');
    expect(daysBucket('garbage', today)).toBe('first');
    expect(daysBucket('2026-12-10', today)).toBe('0');
    expect(daysBucket('2026-12-09', today)).toBe('1');
    expect(daysBucket('2026-12-07', today)).toBe('2-3');
    expect(daysBucket('2026-12-03', today)).toBe('4-7');
    expect(daysBucket('2026-11-26', today)).toBe('8-14');
    expect(daysBucket('2026-11-10', today)).toBe('15-30');
    expect(daysBucket('2026-09-11', today)).toBe('31-90');
    expect(daysBucket('2025-01-01', today)).toBe('90+');
    expect(daysBucket('2027-01-01', today)).toBe('first');
  });
});

describe('analytics: when nothing is sent', () => {
  const base: GateInput = { key: 'phc_x', shareStats: true, privacySignal: false, vercelEnv: 'production', hostname: 'burst-bud.vercel.app', override: false };

  it('sends from production', () => {
    expect(computeGate(base)).toEqual({ send: true, environment: 'prod' });
  });
  it('sends nothing without a key, with the switch off, or with GPC / Do Not Track, override or not', () => {
    expect(computeGate({ ...base, key: undefined }).send).toBe(false);
    expect(computeGate({ ...base, key: '' }).send).toBe(false);
    expect(computeGate({ ...base, shareStats: false, override: true }).send).toBe(false);
    expect(computeGate({ ...base, privacySignal: true, override: true }).send).toBe(false);
  });
  it('sends nothing from previews and localhost unless the dev override is on, then as dev', () => {
    expect(computeGate({ ...base, vercelEnv: 'preview' }).send).toBe(false);
    expect(computeGate({ ...base, vercelEnv: '' }).send).toBe(false);
    expect(computeGate({ ...base, hostname: 'localhost' }).send).toBe(false);
    expect(computeGate({ ...base, vercelEnv: 'preview', override: true })).toEqual({ send: true, environment: 'dev' });
    expect(computeGate({ ...base, hostname: '127.0.0.1', override: true })).toEqual({ send: true, environment: 'dev' });
  });
});

describe('analytics: inputs', () => {
  const k = (key: string, code: string, mods: Partial<Record<'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey', boolean>> = {}) =>
    keyLabel({ key, code, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...mods });
  it('records the actual key', () => {
    expect(k('k', 'KeyK')).toBe('key:K');
    expect(k(' ', 'Space')).toBe('key:Space');
    expect(k('/', 'Slash')).toBe('key:/');
    expect(k('ArrowRight', 'ArrowRight')).toBe('key:ArrowRight');
    expect(k('ArrowRight', 'ArrowRight', { shiftKey: true })).toBe('key:⇧ArrowRight');
    expect(k('z', 'KeyZ', { metaKey: true })).toBe('key:⌘Z');
    expect(k('®', 'KeyR', { altKey: true })).toBe('key:⌥R');
    expect(k('R', 'KeyR', { shiftKey: true })).toBe('key:⇧R');
    expect(k('?', 'Slash', { shiftKey: true })).toBe('key:?');
  });
});

describe('analytics: Action summary', () => {
  it('counts action·place·input with the first time used, and starts over after each summary', () => {
    const s = new ActionSummary();
    s.act('keep', 'stage', 'key:Space', 12.4);
    s.act('keep', 'stage', 'key:Space', 30);
    s.act('keep', 'overview', 'click', 40);
    s.act('gap_typed', 'topbar', 'key:Enter', 41, { from_ms: 1000, to_ms: 1234 });
    const first = s.take()!;
    expect(first.actions).toEqual({
      'keep·stage·key:Space': { count: 2, first_at_s: 12 },
      'keep·overview·click': { count: 1, first_at_s: 40 },
      'gap_typed·topbar·key:Enter': { count: 1, first_at_s: 41, from_ms: 1000, to_ms: 1200 },
    });
    expect(s.take()).toBeNull();
    s.act('keep', 'stage', 'key:Space', 99);
    expect(s.take()!.actions).toEqual({ 'keep·stage·key:Space': { count: 1, first_at_s: 12 } });
  });

  it('counts seek gestures and frames: presses by token, wheel runs by rest, clicks one by one', () => {
    const s = new ActionSummary();
    const press = {};
    s.seek('hold-slide', 1, 0, press);
    s.seek('hold-slide', 1, 500, press);
    s.seek('hold-slide', 2, 900, {});
    s.seek('wheel', 1, 0, 'run');
    s.seek('wheel', 1, 100, 'run');
    s.seek('wheel', 1, 900, 'run');
    s.seek('keys', 5, 0);
    s.seek('keys', 1, 10);
    expect(s.take()!.seek).toEqual({
      'hold-slide': { gestures: 2, frames: 4 },
      wheel: { gestures: 2, frames: 3 },
      keys: { gestures: 2, frames: 6 },
    });
  });

  it('adds how the Visit ended to the last summary only', () => {
    const s = new ActionSummary();
    expect(s.take('closed')).toMatchObject({ visit_end: 'closed', actions: {} });
    s.preview('sc:keep');
    expect(s.take()).toEqual({ actions: {}, seek: {}, previews: { 'sc:keep': 1 } });
  });
});

describe('analytics: Shoot profile', () => {
  const file = (size: number) => ({ size }) as File;
  const photo = (id: string, time: number, extra: Partial<MediaItem> = {}): MediaItem => ({
    id, kind: 'photo', name: id, folder: id.includes('/') ? id.split('/')[0] : '', file: file(5_000_000), time, exifTime: true,
    camera: 'Canon EOS R5', lens: 'RF 100-500mm', width: 8192, height: 5464, ...extra,
  });

  it('describes the shoot in rounded counts and shapes', () => {
    const items: MediaItem[] = [
      ...Array.from({ length: 12 }, (_, i) => photo(`A/${i}.jpg`, 1000 + i * 100)),
      ...Array.from({ length: 3 }, (_, i) => photo(`B/${i}.jpg`, 60_000 + i * 50, { width: 4000, height: 6000, raw: file(30_000_000) })),
      photo('C/x.png', 200_000, { exifTime: false, camera: undefined, lens: undefined, width: undefined, height: undefined }),
      { id: 'v.mp4', kind: 'video', name: 'v.mp4', folder: '', file: file(80_000_000), time: 300_000, exifTime: false },
    ];
    const p = shootProfile(items, { exts: [...Array(15).fill('jpg'), 'cr3', 'cr3', 'cr3', 'png', 'mp4'], skipped: { xmp: 2, txt: 1 } }, true, 1000);
    expect(p).toMatchObject({
      files_total: 20,
      photos: 16,
      videos: 1,
      ext_counts: { jpg: 15, cr3: 3, png: 1, mp4: 1 },
      skipped_counts: { xmp: 2, txt: 1 },
      skipped_reasons: { unsupported: 3 },
      raw_jpg_pairs: 3,
      no_exif: 1,
      subfolders: 3,
      include_subfolders: true,
      cameras: { 'Canon EOS R5': 15 },
      lenses: { 'RF 100-500mm': 15 },
      megapixels_min: 24,
      megapixels_max: 45,
      portrait_share: 0.2,
      gap_ms: 1000,
      bursts: 2, // the undated photo goes in the "No date" group, not counted as a burst
      burst_len_max: 12,
      frame_interval_median_ms: 100,
    });
    expect(p.size_total).toBe(round2(16 * 5e6 + 3 * 30e6 + 80e6));
  });

  it('names the camera once', () => {
    expect(cameraName('Canon', 'Canon EOS R5')).toBe('Canon EOS R5');
    expect(cameraName('SONY', 'ILCE-7M4')).toBe('SONY ILCE-7M4');
    expect(cameraName('NIKON CORPORATION', 'NIKON Z 9')).toBe('NIKON Z 9');
    expect(cameraName(undefined, undefined)).toBeUndefined();
  });
});
