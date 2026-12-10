import exifr from 'exifr';
import { decodeFailed, extOf } from './analytics';
import type { MediaItem } from './types';
import { rotateItemFile, rotateSupport, type Rotation } from './rotate';

/**
 * Two image tiers:
 *  - thumbs: small JPEG blob URLs (for slivers, the scrub strip, neighbouring bursts)
 *  - previews: screen-sized ImageBitmaps kept decoded in memory so scrubbing through a
 *    burst is just a canvas draw per frame, like scrubbing video.
 * Both load through a LIFO queue, so whatever was asked for last (what's on screen) wins.
 */

type Job = () => Promise<void>;

class LifoQueue {
  private jobs: Job[] = [];
  private running = 0;
  private limit: number;
  constructor(limit: number) {
    this.limit = limit;
  }
  push(job: Job) {
    this.jobs.push(job);
    this.pump();
  }
  private pump() {
    while (this.running < this.limit && this.jobs.length) {
      const job = this.jobs.pop()!;
      this.running++;
      job().finally(() => {
        this.running--;
        this.pump();
      });
    }
  }
}

const THUMB_W = 360;
const thumbQueue = new LifoQueue(4);
const previewQueue = new LifoQueue(3);

const thumbs = new Map<string, string | null>();

// ---- rotation ----
// The user's quarter turns, mirrored here from the review state so every cache below can key
// on them: a turned photo is a different picture to cache. Components follow changes with
// useRotation().

const rotations = new Map<string, Rotation>();
const rotationListeners = new Set<() => void>();
export const rotationOf = (id: string): Rotation => rotations.get(id) ?? 0;
export function setRotations(next: Record<string, Rotation>) {
  let changed = false;
  for (const id of rotations.keys()) if (!next[id]) changed = rotations.delete(id) || changed;
  for (const [id, r] of Object.entries(next)) {
    if (rotations.get(id) === r) continue;
    rotations.set(id, r);
    changed = true;
  }
  if (changed) rotationListeners.forEach((l) => l());
}
export function subscribeRotations(l: () => void) {
  rotationListeners.add(l);
  return () => void rotationListeners.delete(l);
}
/** Cache key: the id, plus the turn when there is one. */
const ck = (id: string) => {
  const r = rotationOf(id);
  return r ? `${id}@${r}` : id;
};
const sideways = (id: string) => rotationOf(id) % 180 !== 0;

// Shapes are stored unturned (as the file shows itself) and turned on the way out.
/** Width / height of each photo (after EXIF rotation), learned from any decode. */
const aspects = new Map<string, number>();
/** Full pixel size, known once the photo was decoded at full resolution (for zoom). */
const naturals = new Map<string, { w: number; h: number }>();
const noteAspect = (id: string, bmp: ImageBitmap) => setAspect(id, bmp.width / bmp.height);

export const aspectOf = (id: string): number | undefined => {
  const a = aspects.get(id);
  return a && sideways(id) ? 1 / a : a;
};
/** Record a shape as shown now (turn included). Videos learn theirs from the player. */
export const setAspect = (id: string, shown: number) => void aspects.set(id, sideways(id) ? 1 / shown : shown);
export const naturalSizeOf = (id: string) => {
  const n = naturals.get(id);
  return n && sideways(id) ? { w: n.h, h: n.w } : n;
};
const thumbWaiters = new Map<string, Promise<string | null>>();

/** Decode as shown: EXIF orientation applied, then the user's turn. `width` is the shown width. */
async function decode(item: MediaItem, width?: number): Promise<ImageBitmap | null> {
  const rot = rotationOf(item.id);
  if (rot && rotateSupport(item.file.name) === 'lossless') {
    // Decode the very bytes a save writes, so what you see is what you get.
    const { file, outcome } = await rotateItemFile(item.id, item.file, rot);
    if (outcome === 'rotated') {
      const bmp = await decodeFile(file, width ? { resizeWidth: width } : {});
      if (bmp) return bmp;
    }
  }
  const turned = rot % 180 !== 0;
  const bmp = await decodeFile(item.file, width ? (turned ? { resizeHeight: width } : { resizeWidth: width }) : {});
  return bmp && rot ? turnBitmap(bmp, rot) : bmp;
}

async function decodeFile(file: Blob, size: { resizeWidth?: number; resizeHeight?: number }): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(file, {
      imageOrientation: 'from-image',
      ...(size.resizeWidth || size.resizeHeight ? { ...size, resizeQuality: 'medium' as const } : {}),
    });
  } catch {
    // RAW, or HEIC in a browser that can't decode it: use the preview embedded in EXIF.
    try {
      const buf = await exifr.thumbnail(file);
      if (!buf) {
        countDecodeFailure(file);
        return null;
      }
      const blob = new Blob([buf as BlobPart], { type: 'image/jpeg' });
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      countDecodeFailure(file);
      return null;
    }
  }
}

/** A file that won't decode at all: counted once per file in the Action summary (a skipped file, not a Failure). */
const undecodable = new WeakSet<Blob>();
function countDecodeFailure(file: Blob) {
  if (undecodable.has(file)) return;
  undecodable.add(file);
  decodeFailed(file instanceof File ? extOf(file.name) : 'other');
}

function turnBitmap(bmp: ImageBitmap, rot: Rotation): ImageBitmap {
  const turned = rot % 180 !== 0;
  const c = new OffscreenCanvas(turned ? bmp.height : bmp.width, turned ? bmp.width : bmp.height);
  const ctx = c.getContext('2d')!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
  bmp.close();
  return c.transferToImageBitmap();
}

async function bitmapToUrl(bmp: ImageBitmap, width: number): Promise<string> {
  const scale = Math.min(1, width / bmp.width);
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
  return URL.createObjectURL(blob);
}

export function peekThumb(item: MediaItem): string | null | undefined {
  return thumbs.get(ck(item.id));
}

export function loadThumb(item: MediaItem): Promise<string | null> {
  const key = ck(item.id);
  if (thumbs.has(key)) return Promise.resolve(thumbs.get(key)!);
  const pending = thumbWaiters.get(key);
  if (pending) return pending;
  const p = new Promise<string | null>((resolve) => {
    thumbQueue.push(async () => {
      // Reuse a decoded preview if we already have one: far cheaper than decoding again.
      const cached = previews.get(key);
      const bmp = cached ?? (await decode(item, THUMB_W));
      if (bmp && ck(item.id) === key) noteAspect(item.id, bmp);
      const url = bmp ? await bitmapToUrl(bmp, THUMB_W) : null;
      if (bmp && !cached) bmp.close();
      thumbs.set(key, url);
      thumbWaiters.delete(key);
      resolve(url);
    });
  });
  thumbWaiters.set(key, p);
  return p;
}

// ---- previews (LRU) ----

const MAX_PREVIEWS = 90;
const previews = new Map<string, ImageBitmap>();
const previewWaiters = new Map<string, Promise<ImageBitmap | null>>();
let previewWidth = 1600;

export function setPreviewWidth(px: number) {
  // Round up to a step so resizes don't invalidate everything.
  previewWidth = Math.max(800, Math.min(2400, Math.ceil(px / 400) * 400));
}

export function peekPreview(id: string): ImageBitmap | undefined {
  const key = ck(id);
  const bmp = previews.get(key);
  if (bmp) {
    previews.delete(key);
    previews.set(key, bmp); // mark as recently used
  }
  return bmp;
}

export function loadPreview(item: MediaItem): Promise<ImageBitmap | null> {
  const hit = peekPreview(item.id);
  if (hit) return Promise.resolve(hit);
  const key = ck(item.id);
  const pending = previewWaiters.get(key);
  if (pending) return pending;
  const p = new Promise<ImageBitmap | null>((resolve) => {
    previewQueue.push(async () => {
      const bmp = await decode(item, previewWidth);
      if (bmp) {
        if (ck(item.id) === key) noteAspect(item.id, bmp);
        previews.set(key, bmp);
        while (previews.size > MAX_PREVIEWS) {
          const [oldId, old] = previews.entries().next().value as [string, ImageBitmap];
          previews.delete(oldId);
          old.close();
        }
      }
      previewWaiters.delete(key);
      resolve(bmp);
    });
  });
  previewWaiters.set(key, p);
  return p;
}

/** Queue previews outward from the current frame so the nearest ones decode first. */
export function prefetchAround(items: MediaItem[], index: number, radius = 24) {
  const order: MediaItem[] = [];
  for (let d = radius; d >= 1; d--) {
    if (items[index + d]) order.push(items[index + d]);
    if (items[index - d]) order.push(items[index - d]);
  }
  if (items[index]) order.push(items[index]); // pushed last = runs first (LIFO)
  for (const it of order) if (!previews.has(ck(it.id))) loadPreview(it);
}

// ---- full resolution (zoom) ----
// Only a few: a 24 MP photo is ~96 MB decoded. Current frame plus its neighbours.

const MAX_FULL = 3;
const fulls = new Map<string, ImageBitmap>();
const fullWaiters = new Map<string, Promise<ImageBitmap | null>>();
const fullQueue = new LifoQueue(1);

export function peekFull(id: string): ImageBitmap | undefined {
  const key = ck(id);
  const bmp = fulls.get(key);
  if (bmp) {
    fulls.delete(key);
    fulls.set(key, bmp);
  }
  return bmp;
}

export function loadFull(item: MediaItem): Promise<ImageBitmap | null> {
  const hit = peekFull(item.id);
  if (hit) return Promise.resolve(hit);
  const key = ck(item.id);
  const pending = fullWaiters.get(key);
  if (pending) return pending;
  const p = new Promise<ImageBitmap | null>((resolve) => {
    fullQueue.push(async () => {
      const bmp = await decode(item);
      if (bmp) {
        if (ck(item.id) === key) {
          noteAspect(item.id, bmp);
          naturals.set(item.id, sideways(item.id) ? { w: bmp.height, h: bmp.width } : { w: bmp.width, h: bmp.height });
        }
        fulls.set(key, bmp);
        while (fulls.size > MAX_FULL) {
          const [oldId, old] = fulls.entries().next().value as [string, ImageBitmap];
          fulls.delete(oldId);
          old.close();
        }
      }
      fullWaiters.delete(key);
      resolve(bmp);
    });
  });
  fullWaiters.set(key, p);
  return p;
}

export function clearImageCaches() {
  for (const bmp of fulls.values()) bmp.close();
  fulls.clear();
  aspects.clear();
  naturals.clear();
  for (const url of thumbs.values()) if (url) URL.revokeObjectURL(url);
  thumbs.clear();
  for (const bmp of previews.values()) bmp.close();
  previews.clear();
}
