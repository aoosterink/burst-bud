import { buildItems, scanDirectoryHandle, type ScanResult, type ScannedFile } from './scan';
import { sortByCapture } from './group';
import type { Shoot } from './store';
import { withTimeout } from './timeout';
import { report } from './analytics';

/**
 * Keeps the last opened shoot around so a reload or an accidental Back doesn't lose it.
 *  - Folder picked with the File System Access picker: we store the directory handle in
 *    IndexedDB. Nothing is copied; on reload the browser may ask for read permission again.
 *  - Folder picked with the upload input (or the sample): we copy the files into the
 *    browser's private storage (OPFS) and read them back from there.
 * Labels, gap, position and undo history live in localStorage (see store.ts).
 */

export interface SavedSession {
  rootName: string;
  source: 'handle' | 'opfs';
  handle?: FileSystemDirectoryHandle;
  includeSub: boolean;
  savedAt: number;
  /** OPFS copies get a new modified date; keep the originals (path -> ms) to restore them. */
  mtimes?: Record<string, number>;
}

const DB = 'burst';
const STORE = 'kv';
const KEY = 'session';
const OPFS_DIR = 'session-files';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    // Another tab holding an older connection can stall the open forever.
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

/** How long a browser storage call may take before it counts as hanging. */
const STORAGE_MS = 4000;
/** Writing one file into the browser's storage: generous, a video can be gigabytes. */
const WRITE_MS = 120_000;

async function kv<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise<T>((resolve, reject) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

export async function loadSession(): Promise<SavedSession | null> {
  try {
    return (await withTimeout(kv<SavedSession | undefined>('readonly', (s) => s.get(KEY)), STORAGE_MS, 'Loading the last session')) ?? null;
  } catch (e) {
    console.warn('[burst] could not load the last session', e);
    report(e, { message: 'Loading the last session failed', fingerprint: 'session-load' });
    return null;
  }
}

export async function saveSession(s: SavedSession) {
  try {
    await withTimeout(kv('readwrite', (st) => st.put(s, KEY)), STORAGE_MS, 'Saving the session');
    navigator.storage?.persist?.().catch(() => {});
    return true;
  } catch (e) {
    report(e, { message: 'Saving the session failed', fingerprint: 'session-save' });
    return false;
  }
}

async function opfsDir(create: boolean) {
  const root = await withTimeout(navigator.storage.getDirectory(), STORAGE_MS, 'Opening the browser storage');
  return withTimeout(root.getDirectoryHandle(OPFS_DIR, { create }), STORAGE_MS, 'Opening the local copy');
}

/** Copy files into OPFS. Resolves false when the browser can't (no OPFS or quota). */
export async function copyToLocal(files: ScannedFile[], onProgress?: (done: number, total: number) => void) {
  try {
    const root = await withTimeout(navigator.storage.getDirectory(), STORAGE_MS, 'Opening the browser storage');
    await withTimeout(root.removeEntry(OPFS_DIR, { recursive: true }), WRITE_MS, 'Clearing the last local copy').catch(() => {});
    const base = await opfsDir(true);
    let done = 0;
    for (const f of files) {
      const parts = f.path.split('/');
      let dir = base;
      for (const p of parts.slice(0, -1)) dir = await withTimeout(dir.getDirectoryHandle(p, { create: true }), STORAGE_MS, 'Making a folder in the local copy');
      const fh = await withTimeout(dir.getFileHandle(parts[parts.length - 1], { create: true }), STORAGE_MS, 'Making a file in the local copy');
      const w = await withTimeout(fh.createWritable(), STORAGE_MS, 'Opening a file in the local copy');
      await withTimeout(w.write(f.file), WRITE_MS, 'Writing a file in the local copy');
      await withTimeout(w.close(), WRITE_MS, 'Closing a file in the local copy');
      onProgress?.(++done, files.length);
    }
    return true;
  } catch (e) {
    // Usually QuotaExceededError (no room) or a browser without OPFS.
    report(e, { message: 'Making the local copy failed', fingerprint: 'local-copy' });
    return false;
  }
}

export async function readLocal(rootName: string, mtimes: Record<string, number> = {}): Promise<ScanResult> {
  const scan = await scanDirectoryHandle(await opfsDir(false), true);
  const files = scan.files.map((f) => {
    const t = mtimes[f.path];
    return t === undefined ? f : { path: f.path, file: new File([f.file], f.file.name, { type: f.file.type, lastModified: t }) };
  });
  return { rootName, files, stats: scan.stats };
}

export const mtimesOf = (files: ScannedFile[]) => Object.fromEntries(files.map((f) => [f.path, f.file.lastModified]));

type PermHandle = FileSystemDirectoryHandle & {
  queryPermission(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'read' }): Promise<PermissionState>;
};

/** 'granted' | 'prompt' | 'denied'. Call request=true only from a click. */
export async function handlePermission(h: FileSystemDirectoryHandle, request = false): Promise<PermissionState> {
  const ph = h as PermHandle;
  try {
    const q = await withTimeout(ph.queryPermission({ mode: 'read' }), STORAGE_MS, 'Checking folder permission');
    if (q === 'granted' || !request) return q;
    return await ph.requestPermission({ mode: 'read' });
  } catch (e) {
    console.warn('[burst] folder permission check failed', e);
    report(e, { message: 'Checking the folder permission failed', fingerprint: 'folder-permission' });
    return 'denied';
  }
}

/** Turn a scan into a shoot: read capture times, drop subfolders if asked, sort. */
export async function prepareShoot(scan: ScanResult, includeSub: boolean, onProgress?: (msg: string) => void): Promise<Shoot> {
  const files = includeSub ? scan.files : scan.files.filter((f) => !f.path.includes('/'));
  onProgress?.(`Reading capture times… 0 / ${files.length}`);
  const items = sortByCapture(await buildItems(files, (d, t) => onProgress?.(`Reading capture times… ${d} / ${t}`)));
  return {
    rootName: scan.rootName,
    items,
    byId: new Map(items.map((i) => [i.id, i])),
    subfolders: new Set(items.map((i) => i.folder).filter(Boolean)).size,
  };
}
