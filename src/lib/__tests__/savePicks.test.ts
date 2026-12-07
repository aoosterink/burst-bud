import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { applyRotations, planSave } from '../savePicks';
import { readOrientation, type Rotation } from '../rotate';
import type { MediaItem } from '../types';

const file = (name: string, size = 10) => new File([new Uint8Array(size)], name);
const item = (name: string, folder: string, raw?: string): MediaItem => ({
  id: `${folder}/${name}`, name, folder, kind: 'photo', file: file(name), raw: raw ? file(raw, 30) : undefined, time: 0, exifTime: true,
});

describe('planSave', () => {
  it('copies RAW twins only when asked', () => {
    const items = [item('IMG_1.JPG', 'A', 'IMG_1.CR2'), item('IMG_2.JPG', 'A')];
    expect(planSave(items, true).map((e) => e.name)).toEqual(['IMG_1.JPG', 'IMG_1.CR2', 'IMG_2.JPG']);
    expect(planSave(items, false).map((e) => e.name)).toEqual(['IMG_1.JPG', 'IMG_2.JPG']);
  });
  it('prefixes clashing names with their folder instead of overwriting', () => {
    const items = [item('IMG_1.JPG', 'Cam A'), item('IMG_1.JPG', 'Cam B/Card 2'), item('img_1.jpg', '')];
    expect(planSave(items, true).map((e) => e.name)).toEqual(['IMG_1.JPG', 'Cam B - Card 2 - IMG_1.JPG', 'root - img_1.jpg']);
  });
});

describe('applyRotations', () => {
  it('swaps in turned copies and says which files stay as they were', async () => {
    const jpg = await sharp({ create: { width: 8, height: 4, channels: 3, background: '#888' } }).jpeg().toBuffer();
    const webp = await sharp({ create: { width: 8, height: 4, channels: 3, background: '#888' } }).webp().toBuffer();
    const withData = (it: MediaItem, data: Uint8Array) => ({ ...it, file: new File([data as BlobPart], it.name) });
    const items = [
      withData(item('IMG_1.JPG', 'A', 'IMG_1.CR2'), jpg),
      withData(item('IMG_2.webp', 'A'), webp),
      item('MVI_3.AVI', 'A'),
      item('MVI_4.MTS', 'A'),
      withData(item('IMG_5.JPG', 'A'), jpg),
    ];
    const turns: Record<string, Rotation> = { 'A/IMG_1.JPG': 90, 'A/IMG_2.webp': 180, 'A/MVI_3.AVI': 270, 'A/MVI_4.MTS': 90 };
    const { plan, notes } = await applyRotations(planSave(items, true, (id) => turns[id] ?? 0));
    expect(plan.map((e) => [e.name, !!e.rotated])).toEqual([
      ['IMG_1.JPG', true],
      ['IMG_1.CR2', false],
      ['IMG_2.webp', true],
      ['MVI_3.AVI', false],
      ['MVI_4.MTS', false],
      ['IMG_5.JPG', false],
    ]);
    expect(await readOrientation(plan[0].file)).toBe(6);
    expect(plan[5].file).toBe(items[4].file);
    expect(notes).toEqual([
      { kind: 'tag', formats: ['WebP'], count: 1 },
      { kind: 'original', formats: ['AVI', 'MTS'], count: 2 },
      { kind: 'raw', formats: ['RAW'], count: 1 },
    ]);
  });
});
