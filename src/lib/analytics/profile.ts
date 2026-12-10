import { buildGroups, sortByCapture } from '../group';
import type { MediaItem } from '../types';
import { median, round2, roundCounts } from './round';

/** What the scan saw besides the media items: every media file, and the files it skipped. */
export interface ScanStats {
  /** Lower-case extensions of the media files found. */
  exts: string[];
  /** Lower-case extension → count of the files that aren't photos or videos. */
  skipped: Record<string, number>;
}

const SAFE_EXT = /^[a-z0-9]{1,6}$/;
export const extOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  const e = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  return SAFE_EXT.test(e) ? e : 'other';
};

const minOf = (xs: number[]) => xs.reduce((a, b) => Math.min(a, b), Infinity);
const maxOf = (xs: number[]) => xs.reduce((a, b) => Math.max(a, b), -Infinity);

const count = (keys: Iterable<string>) => {
  const m: Record<string, number> = {};
  for (const k of keys) m[k] = (m[k] ?? 0) + 1;
  return m;
};

/** "Canon" + "Canon EOS R5" → "Canon EOS R5"; capped, single-spaced. */
export function cameraName(make?: unknown, model?: unknown): string | undefined {
  const mk = typeof make === 'string' ? make.replace(/\s+/g, ' ').trim() : '';
  const md = typeof model === 'string' ? model.replace(/\s+/g, ' ').trim() : '';
  if (!mk && !md) return undefined;
  const name = md.toLowerCase().startsWith(mk.toLowerCase().split(' ')[0]) ? md : `${mk} ${md}`.trim();
  return name.slice(0, 48);
}

/** The Shoot profile on `shoot_scanned`: counts and shapes, never names or dates. */
export function shootProfile(unsorted: MediaItem[], stats: ScanStats, includeSub: boolean, gapMs: number): Record<string, unknown> {
  // Bursts and frame intervals only make sense in capture order.
  const items = sortByCapture(unsorted);
  const photos = items.filter((i) => i.kind === 'photo');
  const sized = photos.filter((p) => p.width && p.height);
  const mp = sized.map((p) => (p.width! * p.height!) / 1e6);
  const groups = buildGroups(items, gapMs).filter((g) => g.kind === 'photo' && !g.undated);
  const byId = new Map(items.map((i) => [i.id, i]));
  const intervals: number[] = [];
  for (const g of groups) {
    for (let k = 1; k < g.items.length; k++) {
      const a = byId.get(g.items[k - 1])!;
      const b = byId.get(g.items[k])!;
      if (a.exifTime && b.exifTime) intervals.push(b.time - a.time);
    }
  }
  const lens = groups.map((g) => g.items.length);
  const skippedTotal = Object.values(stats.skipped).reduce((s, n) => s + n, 0);
  const sizeTotal = items.reduce((s, i) => s + i.file.size + (i.raw?.size ?? 0), 0);

  return {
    files_total: round2(stats.exts.length),
    photos: round2(photos.length),
    videos: round2(items.length - photos.length),
    size_total: round2(sizeTotal),
    ext_counts: roundCounts(count(stats.exts.map((e) => (SAFE_EXT.test(e) ? e : 'other')))),
    skipped_counts: roundCounts(stats.skipped),
    skipped_reasons: skippedTotal ? { unsupported: round2(skippedTotal) } : {},
    raw_jpg_pairs: round2(photos.filter((p) => p.raw).length),
    no_exif: round2(photos.filter((p) => !p.exifTime).length),
    subfolders: round2(new Set(items.map((i) => i.folder).filter(Boolean)).size),
    include_subfolders: includeSub,
    cameras: roundCounts(count(photos.flatMap((p) => (p.camera ? [p.camera] : [])))),
    lenses: roundCounts(count(photos.flatMap((p) => (p.lens ? [p.lens] : [])))),
    megapixels_min: mp.length ? round2(minOf(mp)) : null,
    megapixels_max: mp.length ? round2(maxOf(mp)) : null,
    portrait_share: sized.length ? Math.round((sized.filter((p) => p.height! > p.width!).length / sized.length) * 100) / 100 : null,
    gap_ms: round2(gapMs),
    bursts: round2(groups.length),
    burst_len_median: lens.length ? round2(median(lens)!) : null,
    burst_len_max: lens.length ? round2(maxOf(lens)) : null,
    frame_interval_median_ms: intervals.length ? round2(median(intervals)!) : null,
  };
}
