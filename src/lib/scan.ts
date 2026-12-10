import exifr from 'exifr';
import type { MediaItem } from './types';
import { cameraName, extOf, rememberNames, type ScanStats } from './analytics';

const PHOTO_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'heic', 'heif', 'gif', 'tif', 'tiff']);
const RAW_EXT = new Set(['cr2', 'cr3', 'nef', 'nrw', 'arw', 'raf', 'orf', 'rw2', 'dng', 'pef', 'srw', 'x3f']);
const VIDEO_EXT = new Set(['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'mts', 'm2ts']);

export interface ScannedFile {
  path: string; // relative to root, using '/'
  file: File;
}

export interface ScanResult {
  rootName: string;
  files: ScannedFile[];
  /** For the Shoot profile: extensions found and skipped, never names. */
  stats: ScanStats;
}

/** Tally a file the scan saw, and remember its name so no report can carry it. */
function tally(stats: ScanStats, name: string, media: boolean) {
  const e = extOf(name);
  if (media) stats.exts.push(e);
  else stats.skipped[e] = (stats.skipped[e] ?? 0) + 1;
}

const ext = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
const isHidden = (name: string) => name.startsWith('.');

export const supportsDirectoryPicker = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

/** Walk a directory handle recursively (File System Access API: Chrome, Edge, Arc). */
export async function scanDirectoryHandle(
  root: FileSystemDirectoryHandle,
  recursive: boolean,
  onProgress?: (count: number) => void,
): Promise<ScanResult> {
  const files: ScannedFile[] = [];
  const stats: ScanStats = { exts: [], skipped: {} };
  const seen: string[] = [];
  async function walk(dir: FileSystemDirectoryHandle, prefix: string) {
    for await (const entry of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
      if (isHidden(entry.name)) continue;
      seen.push(prefix + entry.name);
      if (entry.kind === 'directory') {
        if (recursive) await walk(entry as FileSystemDirectoryHandle, `${prefix}${entry.name}/`);
      } else if (isMediaName(entry.name)) {
        tally(stats, entry.name, true);
        files.push({ path: prefix + entry.name, file: await (entry as FileSystemFileHandle).getFile() });
        if (files.length % 50 === 0) onProgress?.(files.length);
      } else {
        tally(stats, entry.name, false);
      }
    }
  }
  try {
    await walk(root, '');
  } finally {
    rememberNames(seen, root.name);
  }
  onProgress?.(files.length);
  return { rootName: root.name, files, stats };
}

/** Files from <input webkitdirectory> (works in every modern browser). */
export function scanFileList(list: FileList | File[], recursive: boolean): ScanResult {
  const all = Array.from(list);
  const rootName = (all[0] as File & { webkitRelativePath?: string })?.webkitRelativePath?.split('/')[0] ?? 'Shoot';
  const files: ScannedFile[] = [];
  const stats: ScanStats = { exts: [], skipped: {} };
  const seen: string[] = [];
  for (const file of all) {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const parts = rel.split('/').slice(1); // drop the root folder name
    const path = parts.length ? parts.join('/') : file.name;
    seen.push(path);
    if (path.split('/').some(isHidden)) continue;
    if (!recursive && path.includes('/')) continue;
    const media = isMediaName(file.name);
    tally(stats, file.name, media);
    if (media) files.push({ path, file });
  }
  rememberNames(seen, rootName);
  return { rootName, files, stats };
}

/** Walk a dropped folder (FileSystemEntry API, every browser), skipping hidden files. */
export async function scanEntryTree(root: FileSystemDirectoryEntry): Promise<ScanResult> {
  const files: ScannedFile[] = [];
  const stats: ScanStats = { exts: [], skipped: {} };
  const seen: string[] = [];
  const readAll = (dir: FileSystemDirectoryEntry) =>
    new Promise<FileSystemEntry[]>((resolve, reject) => {
      const reader = dir.createReader();
      const acc: FileSystemEntry[] = [];
      const next = () =>
        reader.readEntries((batch) => {
          if (!batch.length) return resolve(acc);
          acc.push(...batch);
          next(); // readEntries returns at most ~100 entries per call
        }, reject);
      next();
    });
  async function walk(dir: FileSystemDirectoryEntry, prefix: string) {
    for (const entry of await readAll(dir)) {
      if (isHidden(entry.name)) continue;
      seen.push(prefix + entry.name);
      if (entry.isDirectory) await walk(entry as FileSystemDirectoryEntry, `${prefix}${entry.name}/`);
      else if (isMediaName(entry.name)) {
        tally(stats, entry.name, true);
        const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
        files.push({ path: prefix + entry.name, file });
      } else tally(stats, entry.name, false);
    }
  }
  try {
    await walk(root, '');
  } finally {
    rememberNames(seen, root.name);
  }
  return { rootName: root.name, files, stats };
}

/** Loose files dropped without a folder. */
export function scanLoose(list: File[]): ScanResult {
  const stats: ScanStats = { exts: [], skipped: {} };
  const files: ScannedFile[] = [];
  for (const file of list) {
    if (isHidden(file.name)) continue;
    const media = isMediaName(file.name);
    tally(stats, file.name, media);
    if (media) files.push({ path: file.name, file });
  }
  rememberNames(list.map((f) => f.name));
  return { rootName: 'Dropped files', files, stats };
}

export function isMediaName(name: string) {
  if (isHidden(name)) return false;
  const e = ext(name);
  return PHOTO_EXT.has(e) || RAW_EXT.has(e) || VIDEO_EXT.has(e);
}

function splitPath(path: string) {
  const slash = path.lastIndexOf('/');
  const folder = slash === -1 ? '' : path.slice(0, slash);
  const name = slash === -1 ? path : path.slice(slash + 1);
  const dot = name.lastIndexOf('.');
  return { folder, name, base: dot === -1 ? name : name.slice(0, dot) };
}

/**
 * A camera whose clock was never set writes `0000:00:00 00:00:00`, which exifr turns into a
 * date in 1899. Treat anything before 1900 (or unparseable) as no date at all.
 */
export const isRealDate = (d: unknown): d is Date =>
  d instanceof Date && !Number.isNaN(d.getTime()) && d.getFullYear() >= 1900;

interface Exif {
  time: number;
  exif: boolean;
  /** For the Shoot profile only. */
  camera?: string;
  lens?: string;
  width?: number;
  height?: number;
}

const dim = (v: unknown) => (typeof v === 'number' && v > 0 && v < 1e6 ? v : undefined);

/** Read the capture time, with sub-second precision when the camera wrote it, plus camera, lens and size. */
async function readExif(file: File): Promise<Exif> {
  try {
    const tags = await exifr.parse(file, {
      pick: [
        'DateTimeOriginal', 'SubSecTimeOriginal', 'CreateDate', 'SubSecTimeDigitized',
        'Make', 'Model', 'LensModel', 'ExifImageWidth', 'ExifImageHeight', 'ImageWidth', 'ImageHeight', 'Orientation',
      ],
      reviveValues: true,
      translateValues: false,
    });
    let w = dim(tags?.ExifImageWidth) ?? dim(tags?.ImageWidth);
    let h = dim(tags?.ExifImageHeight) ?? dim(tags?.ImageHeight);
    // Orientations 5–8 turn the picture a quarter: the stored width is the shown height.
    if (typeof tags?.Orientation === 'number' && tags.Orientation >= 5 && w && h) [w, h] = [h, w];
    const extra = {
      camera: cameraName(tags?.Make, tags?.Model),
      lens: typeof tags?.LensModel === 'string' ? tags.LensModel.replace(/\s+/g, ' ').trim().slice(0, 48) || undefined : undefined,
      width: w,
      height: h,
    };
    const date = [tags?.DateTimeOriginal, tags?.CreateDate].find(isRealDate);
    if (date) {
      const sub = tags?.SubSecTimeOriginal ?? tags?.SubSecTimeDigitized;
      let ms = 0;
      if (sub !== undefined && sub !== null) {
        const digits = String(sub).trim().replace(/[^0-9]/g, '');
        if (digits) ms = Math.round(Number(`0.${digits}`) * 1000);
      }
      return { time: date.getTime() + ms, exif: true, ...extra };
    }
    return { time: file.lastModified, exif: false, ...extra };
  } catch {
    /* not parseable: fall through */
  }
  return { time: file.lastModified, exif: false };
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>, onDone?: (n: number) => void) {
  const out = new Array<R>(items.length);
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
        if (++done % 25 === 0) onDone?.(done);
      }
    }),
  );
  onDone?.(done);
  return out;
}

/**
 * Turn scanned files into media items. A RAW file with a JPG/HEIC twin of the same name
 * in the same folder is attached to that twin instead of becoming a second frame.
 */
export async function buildItems(files: ScannedFile[], onProgress?: (done: number, total: number) => void) {
  const byKey = new Map<string, { display?: ScannedFile; raw?: ScannedFile; video?: ScannedFile }>();
  for (const f of files) {
    const { folder, base } = splitPath(f.path);
    const e = ext(f.path);
    if (VIDEO_EXT.has(e)) {
      byKey.set(`v:${f.path}`, { video: f });
      continue;
    }
    const key = `${folder}/${base}`;
    const slot = byKey.get(key) ?? {};
    if (RAW_EXT.has(e)) slot.raw = f;
    else slot.display = f;
    byKey.set(key, slot);
  }

  const entries = [...byKey.values()];
  const items = await mapLimit(
    entries,
    8,
    async (slot): Promise<MediaItem> => {
      if (slot.video) {
        const { folder, name } = splitPath(slot.video.path);
        return { id: slot.video.path, kind: 'video', name, folder, file: slot.video.file, time: slot.video.file.lastModified, exifTime: false };
      }
      const main = slot.display ?? slot.raw!;
      const { folder, name } = splitPath(main.path);
      const t = await readExif(main.file);
      // RAW often carries better EXIF than an exported JPG; try it when the JPG has none.
      const time = !t.exif && slot.raw && slot.display ? await readExif(slot.raw.file) : t;
      return {
        id: main.path,
        kind: 'photo',
        name,
        folder,
        file: main.file,
        raw: slot.display ? slot.raw?.file : undefined,
        time: time.time,
        exifTime: time.exif,
        camera: t.camera ?? time.camera,
        lens: t.lens ?? time.lens,
        width: t.width ?? time.width,
        height: t.height ?? time.height,
      };
    },
    (n) => onProgress?.(n, entries.length),
  );
  return items;
}
