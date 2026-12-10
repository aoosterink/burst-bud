import { useMemo, useRef, useState } from 'react';
import { buildGroups, sortByCapture } from '../lib/group';
import {
  buildItems,
  scanDirectoryHandle,
  scanEntryTree,
  scanFileList,
  scanLoose,
  supportsDirectoryPicker,
  type ScanResult,
} from '../lib/scan';
import { act, report, shootOpening, shootScanned } from '../lib/analytics';
import type { MediaItem } from '../lib/types';
import { ThemeToggle } from './ThemeToggle';
import type { Shoot } from '../lib/store';
import { plural, shortDate } from '../lib/format';
import type { SavedSession } from '../lib/session';
import { GapControl, GapIcon } from './GapControl';
import { APP_VERSION } from '../changelog';
import { openChangelog } from './WhatsNew';
import './ImportScreen.css';
import { SOURCE_URL } from '../lib/links';
import { openPrivacy } from '../lib/privacy';

export interface ImportOrigin {
  scan: ScanResult;
  handle?: FileSystemDirectoryHandle;
  includeSub: boolean;
}

interface Props {
  onOpen: (shoot: Shoot, gapMs: number, origin: ImportOrigin) => void;
  /** Last shoot that needs a click to reopen (folder read permission). */
  resume?: { session: SavedSession; onResume: () => void; busy: string | null };
}

interface Loaded {
  scan: ScanResult;
  handle?: FileSystemDirectoryHandle;
  items: MediaItem[]; // all items, sorted
}

// What the person sees when reading a folder fails. The browser's own message is technical and can
// hold file names, so it's never shown or sent.
const SCAN_FAILED = 'Couldn’t read that folder. Try again, or drag the folder onto this page instead.';
const PICKER_FAILED = 'The folder dialog didn’t work. Drag the folder onto this page instead.';

const subfolderCount = (items: MediaItem[]) => new Set(items.map((i) => i.folder).filter(Boolean)).size;

export function ImportScreen({ onOpen, resume }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [includeSub, setIncludeSub] = useState(true);
  const [gapMs, setGapMs] = useState(1000);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  /** The folder picker exists but was blocked, so the upload input stood in. */
  const pickerBlocked = useRef(false);

  async function ingest(scan: ScanResult, handle?: FileSystemDirectoryHandle) {
    if (!scan.files.length) {
      shootScanned([], scan.stats, includeSub, gapMs);
      setError(`No photos or videos found in “${scan.rootName}”.`);
      setProgress(null);
      return;
    }
    setProgress(`Reading capture times… 0 / ${scan.files.length}`);
    const items = sortByCapture(await buildItems(scan.files, (done, total) => setProgress(`Reading capture times… ${done} / ${total}`)));
    shootScanned(items, scan.stats, includeSub, gapMs);
    setLoaded({ scan, handle, items });
    setProgress(null);
  }

  // ---------- drag & drop: a folder (or loose files) anywhere on the screen ----------
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  function onDragEnter(e: React.DragEvent) {
    if (!hasFiles(e) || progress) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  }
  function onDragOver(e: React.DragEvent) {
    if (!hasFiles(e) || progress) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }
  function onDragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDragging(false);
  }
  async function onDrop(e: React.DragEvent) {
    if (!hasFiles(e) || progress) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    setError(null);
    // Grab everything synchronously: the DataTransfer is emptied once this handler yields.
    const items = Array.from(e.dataTransfer.items).filter((i) => i.kind === 'file');
    const first = items[0] as (DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }) | undefined;
    const handlePromise = items.length === 1 && first?.getAsFileSystemHandle ? first.getAsFileSystemHandle() : null;
    const entries = items.map((i) => i.webkitGetAsEntry()).filter((x): x is FileSystemEntry => !!x);
    const looseFiles = Array.from(e.dataTransfer.files);
    act('choose_folder', 'import', 'drop');
    try {
      setProgress('Scanning folder…');
      // Chromium: a real directory handle, so the shoot can be resumed later like a picked folder.
      const handle = handlePromise ? await handlePromise.catch(() => null) : null;
      if (handle?.kind === 'directory') {
        const dir = handle as FileSystemDirectoryHandle;
        shootOpening('drop', { drop_kind: 'handle' });
        await ingest(await scanDirectoryHandle(dir, true, (n) => setProgress(`Scanning folder… ${n} files`)), dir);
        return;
      }
      const dirEntry = entries.length === 1 && entries[0].isDirectory ? (entries[0] as FileSystemDirectoryEntry) : null;
      if (dirEntry) {
        shootOpening('drop', { drop_kind: 'entries' });
        await ingest(await scanEntryTree(dirEntry));
        return;
      }
      shootOpening('drop', { drop_kind: 'loose' });
      await ingest(scanLoose(looseFiles));
    } catch (err) {
      report(err, { message: 'Scanning a dropped folder failed', fingerprint: 'scan:drop' });
      setError(SCAN_FAILED);
      setProgress(null);
    }
  }

  async function pickFolder() {
    setError(null);
    if (!supportsDirectoryPicker()) {
      inputRef.current?.click();
      return;
    }
    const asked = performance.now();
    let handle: FileSystemDirectoryHandle;
    try {
      handle = await (window as unknown as { showDirectoryPicker: (o?: object) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({
        id: 'burst-shoot',
        mode: 'read',
      });
    } catch (e) {
      const name = (e as DOMException)?.name;
      // Some browsers expose the folder picker but block it (embedded app browsers, iframes,
      // strict privacy settings): it fails, or "cancels" before a dialog could even show.
      // Fall back to the plain folder upload input, which works everywhere.
      const blocked = name === 'SecurityError' || name === 'NotAllowedError' || name === 'TypeError' || (name === 'AbortError' && performance.now() - asked < 400);
      if (blocked) {
        pickerBlocked.current = true;
        report(e, { message: 'The folder picker was blocked', fingerprint: `picker-blocked:${name}` });
        inputRef.current?.click();
        // If that is blocked too (e.g. an automation extension intercepts every file dialog on
        // this tab), the input opens nothing either: say so instead of doing nothing.
        setError('Your browser didn’t open the folder dialog. Drag the folder onto this page instead, or open Burst Bud in a new tab without browser-automation extensions attached.');
      } else if (name !== 'AbortError') {
        report(e, { message: 'The folder picker failed', fingerprint: 'picker-error' });
        setError(PICKER_FAILED);
      }
      return;
    }
    try {
      shootOpening('picker');
      setProgress('Scanning folder…');
      const scan = await scanDirectoryHandle(handle, true, (n) => setProgress(`Scanning folder… ${n} files`));
      await ingest(scan, handle);
    } catch (e) {
      report(e, { message: 'Scanning a picked folder failed', fingerprint: 'scan:picker' });
      setError(SCAN_FAILED);
      setProgress(null);
    }
  }

  const included = useMemo(
    () => (loaded ? (includeSub ? loaded.items : loaded.items.filter((i) => i.folder === '')) : []),
    [loaded, includeSub],
  );
  const photoCount = included.filter((i) => i.kind === 'photo').length;
  const videoCount = included.length - photoCount;
  const burstCount = useMemo(() => buildGroups(included, gapMs).filter((g) => g.kind === 'photo').length, [included, gapMs]);
  const noExif = included.filter((i) => i.kind === 'photo' && !i.exifTime).length;

  function open() {
    if (!loaded || !included.length) return;
    act('open_timeline', 'import');
    onOpen(
      {
        rootName: loaded.scan.rootName,
        items: included,
        byId: new Map(included.map((i) => [i.id, i])),
        subfolders: subfolderCount(included),
      },
      gapMs,
      { scan: loaded.scan, handle: loaded.handle, includeSub },
    );
  }

  return (
    <div
      className={dragging ? 'import is-dragging' : 'import'}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <ThemeToggle className="icon-btn import-theme" place="import" />
      <button className="import-version" onClick={() => openChangelog('import')} title="What’s new">
        v{APP_VERSION}
      </button>
      <div className="drop-veil" aria-hidden>
        <span>Drop the folder to import</span>
      </div>

      <main className="import-main">
        <BurstShowcase />

        <div className="import-side">
        <section className="import-card">
          {resume && !loaded && (
            <div className="resume">
              <div>
                <span className="eyebrow">Last shoot</span>
                <h3>{resume.session.rootName}</h3>
                <span className="muted small">
                  {resume.busy ?? `Opened ${shortDate(resume.session.savedAt)} · your labels are saved`}
                </span>
              </div>
              <button className="primary" onClick={() => (act('resume', 'import'), resume.onResume())} disabled={!!resume.busy}>
                Resume →
              </button>
            </div>
          )}
          <h2>Import a folder</h2>
          <p className="muted">A whole shoot, including folders inside folders.</p>

          {loaded ? (
            <div className="folder-card">
              <span className="eyebrow">Folder</span>
              <h3>{loaded.scan.rootName}</h3>
              <div className="folder-meta">
                <span className="muted">
                  {plural(photoCount, 'photo')} · {plural(videoCount, 'video')} · {plural(subfolderCount(loaded.items), 'subfolder')}
                </span>
                <button className="link" onClick={() => (act('change_folder', 'import'), pickFolder())}>Change folder</button>
              </div>
            </div>
          ) : (
            <button className="dropzone" onClick={() => (act('choose_folder', 'import'), pickFolder())} disabled={!!progress}>
              <span className="dz-title">
                {!progress && (
                  <svg width="20" height="20" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
                    <path d="M1.5 4.5a1 1 0 0 1 1-1h3.6l1.5 1.6h5.9a1 1 0 0 1 1 1v6.4a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" />
                  </svg>
                )}
                {progress ?? 'Choose or drop a folder'}
              </span>
              <span className="dz-formats small">JPG · PNG · HEIC · RAW (with or without JPG twin) · video</span>
            </button>
          )}
          {loaded && progress && <p className="muted small">{progress}</p>}
          {error && <p className="error">{error}</p>}

          <label className="check">
            <input type="checkbox" checked={includeSub} onChange={(e) => (act('include_subfolders', 'import'), setIncludeSub(e.target.checked))} />
            <span className="box" aria-hidden />
            Include all subfolders
          </label>

          <hr />

          <h3 className="h-sub with-icon"><GapIcon /> Gap between groups</h3>
          <div className="gap-row">
            <p className="muted">Start a new group when the time between two photos is longer than:</p>
            <GapControl place="import" valueMs={gapMs} onChange={setGapMs} />
          </div>
          {loaded && <p className="accent small">{plural(burstCount, 'burst')} detected</p>}
          <p className="muted small">
            You can adjust this later.
            {noExif > 0 && ` ${plural(noExif, 'photo')} had no capture date, so ${noExif === 1 ? 'it goes' : 'they go'} in a “No date” group at the end.`}
          </p>

          <button className="primary wide" onClick={open} disabled={!loaded || !included.length}>
            Open timeline →
          </button>

          <input
            ref={inputRef}
            type="file"
            hidden
            multiple
            {...{ webkitdirectory: '' } /* non-standard but universally supported */}
            onChange={async (e) => {
              if (!e.target.files?.length) return;
              setError(null);
              shootOpening('upload', { picker_blocked: pickerBlocked.current });
              setProgress('Scanning folder…');
              try {
                await ingest(scanFileList(e.target.files, true));
              } catch (err) {
                report(err, { message: 'Scanning an uploaded folder failed', fingerprint: 'scan:upload' });
                setError(SCAN_FAILED);
                setProgress(null);
              }
              e.target.value = '';
            }}
          />
        </section>

        <ul className="import-trust">
          <li>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 1.8 2.8 3.9v3.7c0 3.2 2.2 5.6 5.2 6.6 3-1 5.2-3.4 5.2-6.6V3.9z" />
              <path d="m5.8 8 1.6 1.6 2.9-3.1" />
            </svg>
            Your originals stay put. Keep and archive only change review labels.
          </li>
          <li>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="7" width="10" height="7.2" rx="1.4" />
              <path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" />
              <path d="M8 10v1.6" />
            </svg>
            <span>
              Runs entirely in your browser, your files are never uploaded.
              <button className="trust-link" onClick={openPrivacy}>
                I collect anonymous stats to improve the product ↗
              </button>
              <a className="trust-link" href={SOURCE_URL} target="_blank" rel="noreferrer" onClick={() => act('source_link', 'import')}>
                View the source code to exercise skepticism ↗
              </a>
            </span>
          </li>
        </ul>
        </div>
      </main>
    </div>
  );
}

/* ---------- backdrop: the surf burst photo, one surfer framed as the keeper ---------- */

function BurstShowcase() {
  return (
    <section className="import-show" aria-label="Burst Bud: pick the keeper from each burst">
      <div className="show-photo" role="img" aria-label="A surfer's turn shot as a burst of five frames, with one frame marked as kept" />
      <div className="show-copy">
        <h1>Burst Bud</h1>
        <p>Sort out your shit.</p>
      </div>
    </section>
  );
}
