import type { MediaItem } from './types';
import { formatLabel, rotateItemFile, type Rotation } from './rotate';

/**
 * Copy the kept files into a folder the user picks (File System Access API: Chrome,
 * Edge, Arc). Files go into one flat folder; if two sources share a file name (two
 * camera bodies), the later one is prefixed with its subfolder. A file that already
 * exists with the same size is skipped, so saving again only copies new picks.
 */

export const canSavePicks = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

export interface SavePlanEntry {
  name: string; // file name in the destination
  file: File;
  /** The item's id and the user's turn: set on the photo or video itself, not its RAW twin. */
  id?: string;
  rotation?: Rotation;
  /** The copy carries the turn (in its metadata), so it replaces a copy saved before the turn. */
  rotated?: boolean;
}

export interface SaveProgress {
  done: number; // files handled
  total: number;
  bytesDone: number;
  bytesTotal: number;
  copied: number;
  skipped: number;
  failed: string[];
}

/** Destination names for the kept items (and their RAW twins when asked). */
export function planSave(items: MediaItem[], includeRaw: boolean, rotationOf: (id: string) => Rotation = () => 0): SavePlanEntry[] {
  const used = new Set<string>();
  const plan: SavePlanEntry[] = [];
  const add = (file: File, folder: string, extra: Partial<SavePlanEntry> = {}) => {
    let name = file.name;
    if (used.has(name.toLowerCase())) {
      const prefix = folder ? folder.split('/').join(' - ') : 'root';
      name = `${prefix} - ${file.name}`;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${prefix} - ${n} - ${file.name}`;
    }
    used.add(name.toLowerCase());
    plan.push({ name, file, ...extra });
  };
  for (const it of items) {
    const rotation = rotationOf(it.id);
    add(it.file, it.folder, rotation ? { id: it.id, rotation } : {});
    // RAW files keep their original orientation (each RAW format is its own container).
    if (includeRaw && it.raw) add(it.raw, it.folder, rotation ? { rotation } : {});
  }
  return plan;
}

/** One line of the "won't be rotated" note: formats, how many, what happens to them. */
export interface RotateNote {
  formats: string[];
  count: number;
  kind: 'tag' | 'original' | 'raw';
}

/**
 * Swap in the turned copies (see rotate.ts) and say which turned files won't show turned:
 * formats that only take a tag many apps ignore, formats that can't take one, RAW twins.
 */
export async function applyRotations(plan: SavePlanEntry[]): Promise<{ plan: SavePlanEntry[]; notes: RotateNote[] }> {
  const tagged: string[] = [];
  const original: string[] = [];
  let raws = 0;
  const out = await Promise.all(
    plan.map(async (e) => {
      if (!e.rotation) return e;
      if (!e.id) {
        raws++;
        return e;
      }
      const { file, outcome } = await rotateItemFile(e.id, e.file, e.rotation);
      if (outcome === 'tagged') tagged.push(formatLabel(e.file.name));
      if (outcome === 'unchanged') original.push(formatLabel(e.file.name));
      return outcome === 'unchanged' ? e : { ...e, file, rotated: true };
    }),
  );
  const uniq = (a: string[]) => [...new Set(a)];
  const notes: RotateNote[] = [];
  if (tagged.length) notes.push({ formats: uniq(tagged), count: tagged.length, kind: 'tag' });
  if (original.length) notes.push({ formats: uniq(original), count: original.length, kind: 'original' });
  if (raws) notes.push({ formats: ['RAW'], count: raws, kind: 'raw' });
  return { plan: out, notes };
}

type PickerWindow = Window & {
  showDirectoryPicker(o: { id?: string; mode?: 'read' | 'readwrite'; startIn?: FileSystemHandle | string }): Promise<FileSystemDirectoryHandle>;
};

/** Ask for a destination. Starts in the imported folder when we have it. */
export async function pickDestination(startIn?: FileSystemDirectoryHandle) {
  const w = window as unknown as PickerWindow;
  try {
    return await w.showDirectoryPicker({ id: 'burst-save', mode: 'readwrite', startIn: startIn ?? 'pictures' });
  } catch (e) {
    // Some browsers reject a startIn handle they can't use; retry without it.
    if ((e as DOMException)?.name === 'AbortError') throw e;
    return await w.showDirectoryPicker({ id: 'burst-save', mode: 'readwrite' });
  }
}

export async function savePicks(
  dest: FileSystemDirectoryHandle,
  plan: SavePlanEntry[],
  onProgress: (p: SaveProgress) => void,
  shouldStop: () => boolean,
): Promise<SaveProgress> {
  const p: SaveProgress = {
    done: 0,
    total: plan.length,
    bytesDone: 0,
    bytesTotal: plan.reduce((s, e) => s + e.file.size, 0),
    copied: 0,
    skipped: 0,
    failed: [],
  };
  onProgress({ ...p });
  for (const entry of plan) {
    if (shouldStop()) break;
    try {
      let exists = false;
      try {
        const existing = await (await dest.getFileHandle(entry.name)).getFile();
        exists = existing.size === entry.file.size;
      } catch {
        /* not there yet */
      }
      // A turned copy replaces one saved before the turn (a tag change can leave the size as it was).
      if (exists && !entry.rotated) p.skipped++;
      else {
        const fh = await dest.getFileHandle(entry.name, { create: true });
        const w = await fh.createWritable();
        await w.write(entry.file);
        await w.close();
        p.copied++;
      }
    } catch {
      p.failed.push(entry.name);
    }
    p.done++;
    p.bytesDone += entry.file.size;
    onProgress({ ...p });
  }
  return p;
}

export const formatBytes = (b: number) =>
  b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(b >= 1e8 ? 0 : 1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`;
