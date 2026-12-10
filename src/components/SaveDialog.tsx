import { useEffect, useMemo, useRef, useState } from 'react';
import './SaveDialog.css';
import type { MediaItem } from '../lib/types';
import { applyRotations, canSavePicks, formatBytes, pickDestination, planSave, savePicks, type RotateNote, type SavePlanEntry, type SaveProgress } from '../lib/savePicks';
import type { Rotation } from '../lib/rotate';
import { buildZip, downloadBlob, releaseLastDownload, splitParts, zipSize } from '../lib/zipPicks';
import { plural } from '../lib/format';
import { SOURCE_URL } from '../lib/links';
import { act, rememberNames, report, saveDialogClosed, saveDialogOpened, saveFinished, saveStarted } from '../lib/analytics';

interface Props {
  shootName: string;
  kept: MediaItem[];
  rotationOf: (id: string) => Rotation;
  /** The imported folder: the picker starts there, so its parent is one step up. */
  startIn?: FileSystemDirectoryHandle;
  onClose: () => void;
}

type Phase =
  | { kind: 'setup'; error?: string; folderBlocked?: boolean }
  // Chrome / Edge / Arc: copy straight into a folder
  | { kind: 'saving'; progress: SaveProgress; dest: string }
  | { kind: 'done'; progress: SaveProgress; dest: string; stopped: boolean }
  // Safari / Firefox: download a ZIP (in parts when very large)
  | { kind: 'zipping'; part: number; done: number; total: number }
  | { kind: 'zipped'; downloaded: number[]; error?: string };

/** Milliseconds since `t0` (and `t0` itself with no argument); only called from event handlers. */
const elapsed = (t0 = 0) => performance.now() - t0;
const cleanName = (s: string) => s.replace(/[/\\:*?"<>|]+/g, '-').replace(/^\.+/, '').trim();

export function SaveDialog({ shootName, kept, rotationOf, startIn, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [includeRaw, setIncludeRaw] = useState(true);
  const [newFolder, setNewFolder] = useState(true);
  const [folderName, setFolderName] = useState(`${shootName} picks`);
  const [phase, setPhase] = useState<Phase>({ kind: 'setup' });
  const stop = useRef(false);
  const zipMode = !canSavePicks();

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);

  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return; // StrictMode runs effects twice in dev
    opened.current = true;
    saveDialogOpened(zipMode ? 'zip' : 'folder', kept.length);
  }, [zipMode, kept.length]);
  useEffect(() => () => saveDialogClosed(), []);

  const rawCount = kept.filter((k) => k.raw).length;
  const basePlan = useMemo(() => planSave(kept, includeRaw, rotationOf), [kept, includeRaw, rotationOf]);
  // Turned picks are saved from turned copies (metadata only); building them reads a few headers.
  const [rotated, setRotated] = useState<{ for: SavePlanEntry[]; plan: SavePlanEntry[]; notes: RotateNote[] } | null>(null);
  useEffect(() => {
    let alive = true;
    applyRotations(basePlan).then((r) => alive && setRotated({ for: basePlan, ...r }));
    return () => {
      alive = false;
    };
  }, [basePlan]);
  const ready = rotated?.for === basePlan;
  const plan = ready ? rotated.plan : basePlan;
  const notes = ready ? rotated.notes : [];
  const bytes = plan.reduce((s, e) => s + e.file.size, 0);
  const photos = kept.filter((k) => k.kind === 'photo').length;
  const videos = kept.length - photos;
  const parts = useMemo(() => (zipMode ? splitParts(plan) : [plan]), [zipMode, plan]);
  const zipFolder = cleanName(folderName) || `${cleanName(shootName)} picks`;
  const zipName = (i: number) => (parts.length > 1 ? `${zipFolder} (part ${i + 1} of ${parts.length}).zip` : `${zipFolder}.zip`);

  // ---------- Chrome: copy into a folder ----------
  async function startFolder() {
    const name = cleanName(folderName);
    if (newFolder && !name) return setPhase({ kind: 'setup', error: 'Give the new folder a name.' });
    rememberNames([name]);
    saveStarted({ mode: 'folder', include_raw: includeRaw, new_folder: newFolder });
    const t0 = elapsed();
    const finished = (outcome: 'completed' | 'stopped' | 'refused' | 'failed', r?: { copied: number; skipped: number; failed: string[] }) =>
      saveFinished({ mode: 'folder', outcome, copied: r?.copied ?? 0, skipped: r?.skipped ?? 0, failed: r?.failed.length ?? 0, ms: elapsed(t0), files: plan.length, bytes });
    let dest: FileSystemDirectoryHandle;
    try {
      const parent = await pickDestination(startIn);
      rememberNames([parent.name]);
      dest = newFolder ? await parent.getDirectoryHandle(name, { create: true }) : parent;
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return finished('stopped'); // picker closed
      // Usually the browser refusing that spot (e.g. a system folder) or edit access being declined.
      report(e, { message: 'The browser refused the save folder', fingerprint: 'save-folder-refused' });
      finished('refused');
      return setPhase({ kind: 'setup', folderBlocked: true });
    }
    stop.current = false;
    let result: SaveProgress;
    try {
      result = await savePicks(
        dest,
        plan,
        (progress) => setPhase({ kind: 'saving', progress, dest: dest.name }),
        () => stop.current,
      );
    } catch (e) {
      report(e, { message: 'Saving the picks failed', fingerprint: 'save-folder' });
      finished('failed');
      return setPhase({ kind: 'setup', error: 'Saving stopped with an error. Try again, or pick another folder.' });
    }
    const outcome = stop.current ? 'stopped' : result.failed.length && !result.copied && !result.skipped ? 'failed' : 'completed';
    finished(outcome, result);
    setPhase({ kind: 'done', progress: result, dest: dest.name, stopped: stop.current });
  }

  // ---------- Safari / Firefox: download a ZIP part ----------
  async function downloadPart(i: number) {
    const before = phase.kind === 'zipped' ? phase.downloaded : [];
    releaseLastDownload();
    rememberNames([zipFolder]);
    saveStarted({ mode: 'zip', include_raw: includeRaw, zip_parts: parts.length });
    const t0 = elapsed();
    const part = parts[i];
    const partBytes = part.reduce((s, e) => s + e.file.size, 0);
    const finished = (outcome: 'completed' | 'failed') =>
      saveFinished({ mode: 'zip', outcome, copied: outcome === 'completed' ? part.length : 0, skipped: 0, failed: outcome === 'failed' ? part.length : 0, ms: elapsed(t0), files: part.length, bytes: partBytes });
    try {
      const blob = await buildZip(part, zipFolder, (done, total) => setPhase({ kind: 'zipping', part: i, done, total }));
      downloadBlob(blob, zipName(i));
      finished('completed');
      setPhase({ kind: 'zipped', downloaded: [...new Set([...before, i])] });
    } catch (e) {
      console.error(e);
      report(e, { message: 'Building the ZIP failed', fingerprint: 'zip-build' });
      finished('failed');
      // Usually the browser refusing to hold another large file ("Failed to fetch").
      setPhase({
        kind: 'zipped',
        downloaded: before,
        error: "Couldn't build the ZIP. The browser may be short on memory or disk space. Close other tabs or free up some space, then try again.",
      });
    }
  }

  const busy = phase.kind === 'saving' || phase.kind === 'zipping';
  const defaultName = `${shootName} picks`;
  /** The folder name was changed by hand (counted when the field is left). */
  const nameEdited = () => folderName !== defaultName && act('save_folder_name_edit', 'save-dialog');

  return (
    <dialog
      ref={ref}
      className="confirm save-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (busy) return;
        act(phase.kind === 'setup' ? 'save_cancel' : 'save_done', 'save-dialog');
        onClose();
      }}
      aria-labelledby="save-title"
    >
      {phase.kind === 'setup' && (
        <>
          <h2 id="save-title">{zipMode ? 'Download your picks' : 'Save a copy of your picks'}</h2>
          <p className="muted">
            {zipMode ? 'Downloads' : 'Copies'} {plural(photos, 'kept photo')}
            {videos ? ` and ${plural(videos, 'video')}` : ''} {zipMode ? 'as a ZIP' : 'into a folder'}. Your originals stay where they are.
          </p>

          <div className="save-summary">
            <strong>{plural(plan.length, 'file')}</strong>
            <span className="muted">
              {formatBytes(bytes)}
              {zipMode && parts.length > 1 && ` · ${parts.length} ZIP parts`}
            </span>
          </div>

          {rawCount > 0 && (
            <label className="check">
              <input type="checkbox" checked={includeRaw} onChange={(e) => (act('save_include_raw', 'save-dialog'), setIncludeRaw(e.target.checked))} />
              <span className="box" aria-hidden />
              Include RAW files ({rawCount})
            </label>
          )}

          {zipMode ? (
            <>
              <label className="save-label" htmlFor="zip-folder">Folder inside the ZIP</label>
              <input id="zip-folder" className="save-name zip" value={folderName} onChange={(e) => setFolderName(e.target.value)} onBlur={nameEdited} spellCheck={false} />
              {parts.length > 1 && (
                <p className="save-hint muted small">This selection is large, so it comes in parts of up to 1.8 GB. Unzip them all into the same place.</p>
              )}
            </>
          ) : (
            <>
              <label className="check">
                <input type="checkbox" checked={newFolder} onChange={(e) => (act('save_new_folder', 'save-dialog'), setNewFolder(e.target.checked))} />
                <span className="box" aria-hidden />
                Create a new folder
              </label>
              {newFolder && (
                <input className="save-name" value={folderName} onChange={(e) => setFolderName(e.target.value)} onBlur={nameEdited} aria-label="New folder name" spellCheck={false} />
              )}
            </>
          )}
          {notes.length > 0 && <RotateNotes notes={notes} />}
          {phase.error && <p className="error">{phase.error}</p>}
          {phase.folderBlocked && <FolderBlocked folder={cleanName(folderName) || 'your picks folder'} newFolder={newFolder} />}

          <div className="confirm-actions">
            <button className="btn subtle" onClick={() => (act('save_cancel', 'save-dialog'), onClose())}>
              Cancel
            </button>
            {zipMode ? (
              <button className="primary" onClick={() => (act('save_download_part', 'save-dialog'), downloadPart(0))} disabled={!plan.length || !ready} autoFocus>
                {parts.length > 1 ? `Download part 1 of ${parts.length}` : 'Download ZIP'}
              </button>
            ) : (
              <button className="primary" onClick={startFolder} disabled={!plan.length || !ready} autoFocus>
                Choose folder & save
              </button>
            )}
          </div>
        </>
      )}

      {phase.kind === 'saving' && (
        <>
          <h2 id="save-title">Saving to “{phase.dest}”</h2>
          <p className="muted">
            {phase.progress.done} of {plural(phase.progress.total, 'file')} · {formatBytes(phase.progress.bytesDone)} of {formatBytes(phase.progress.bytesTotal)}
          </p>
          <ProgressBar value={phase.progress.bytesTotal ? phase.progress.bytesDone / phase.progress.bytesTotal : 1} />
          <div className="confirm-actions">
            <button className="btn subtle" onClick={() => (act('save_stop', 'save-dialog'), (stop.current = true))}>
              Stop
            </button>
          </div>
        </>
      )}

      {phase.kind === 'done' && (
        <>
          <h2 id="save-title">{phase.stopped ? 'Stopped' : phase.progress.failed.length ? 'Saved, with problems' : 'Saved'}</h2>
          <p className="muted">
            {plural(phase.progress.copied, 'file')} copied to “{phase.dest}”
            {phase.progress.skipped > 0 && ` · ${phase.progress.skipped} already there`}
            {phase.stopped && ` · ${phase.progress.total - phase.progress.done} not copied`}.
          </p>
          {phase.progress.failed.length > 0 && (
            <p className="error">
              Couldn't copy {plural(phase.progress.failed.length, 'file')}: {phase.progress.failed.slice(0, 4).join(', ')}
              {phase.progress.failed.length > 4 ? '…' : ''}
            </p>
          )}
          <div className="confirm-actions">
            <button className="primary" onClick={() => (act('save_done', 'save-dialog'), onClose())} autoFocus>
              Done
            </button>
          </div>
        </>
      )}

      {phase.kind === 'zipping' && (
        <>
          <h2 id="save-title">Building {parts.length > 1 ? `part ${phase.part + 1} of ${parts.length}` : 'your ZIP'}</h2>
          <p className="muted">
            {formatBytes(phase.done)} of {formatBytes(phase.total)} · nothing leaves your computer
          </p>
          <ProgressBar value={phase.total ? phase.done / phase.total : 0} />
        </>
      )}

      {phase.kind === 'zipped' && (
        <>
          <h2 id="save-title">{phase.downloaded.length === parts.length ? 'Downloaded' : `Part ${phase.downloaded.length} of ${parts.length} downloaded`}</h2>
          <p className="muted">
            {parts.length > 1
              ? 'Download each part, then unzip them into the same place.'
              : `Look for “${zipName(0)}” in your downloads and unzip it next to ${shootName}.`}
          </p>
          {phase.error && <p className="error">{phase.error}</p>}
          <div className="zip-parts">
            {parts.map((p, i) => (
              <button key={i} className={phase.downloaded.includes(i) ? 'btn subtle' : 'primary'} onClick={() => (act(phase.downloaded.includes(i) ? 'save_download_again' : 'save_download_part', 'save-dialog'), downloadPart(i))}>
                {phase.downloaded.includes(i) ? '✓ ' : ''}
                {parts.length > 1 ? `Part ${i + 1}` : 'Download again'} · {formatBytes(zipSize(p, zipFolder))}
              </button>
            ))}
          </div>
          <div className="confirm-actions">
            <button className={phase.downloaded.length === parts.length ? 'primary' : 'btn subtle'} onClick={() => (act('save_done', 'save-dialog'), onClose())}>
              Done
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}

/** Rotated picks that won't show rotated everywhere, one line per case. */
function RotateNotes({ notes }: { notes: RotateNote[] }) {
  const what = (n: RotateNote) => (n.kind === 'tag' ? 'saved with a rotation tag that many apps ignore' : `kept in ${n.count === 1 ? 'its' : 'their'} original orientation`);
  return (
    <div className="save-notes" role="note">
      <strong>Some files won't be rotated on export:</strong>
      <ul>
        {notes.map((n) => (
          <li key={n.kind}>
            {n.kind === 'raw' ? (n.count === 1 ? 'RAW file' : 'RAW files') : n.formats.join(', ')} ({n.count}): {what(n)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="save-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <span style={{ transform: `scaleX(${value})` }} />
    </div>
  );
}


/** Shown when the browser won't let us write where the user picked. */
function FolderBlocked({ folder, newFolder }: { folder: string; newFolder: boolean }) {
  return (
    <div className="save-blocked" role="alert">
      <strong>Your browser didn't allow saving there.</strong>
      <p>
        To save your picks, Burst Bud needs permission to {newFolder ? <>create one folder, <b>{folder}</b>, and </> : null}copy your kept files into it.
        It never changes, moves or deletes anything else, and nothing is uploaded: it all happens on your computer.
      </p>
      <p>
        Browsers block some places, like system folders. Pick a folder next to your shoot and choose <b>Edit files</b> when your browser asks.
      </p>
      <a href={SOURCE_URL} target="_blank" rel="noreferrer" onClick={() => act('source_link', 'save-dialog')}>
        Check the source code on GitHub ↗
      </a>
    </div>
  );
}
