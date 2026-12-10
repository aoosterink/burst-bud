import type { MediaItem } from './types';
import { rotateItemFile, rotateSupport, type Rotation } from './rotate';
import { rotationOf } from './images';
import { getSettings, setSetting } from './settings';

/**
 * Video elements live in a small pool keyed by item id, outside React. The focused video and
 * its neighbouring videos keep an element with preload="auto", so arriving on a video can
 * start playback straight from buffered data; the player component only moves the element
 * into the stage. Leaving a video remembers where it was.
 */

export interface VideoEntry {
  el: HTMLVideoElement;
  url: string | null;
  /** Resolves once the element has its source. */
  ready: Promise<void>;
  /**
   * Turn still to apply on screen with CSS. MP4 / MOV play from a copy with the turn in
   * the file itself (the browser shows it upright); other formats can't carry it.
   */
  cssRotation: Rotation;
  dropped: boolean;
}

/** Keyed by item id and turn: turning a video swaps in a new element. */
const pool = new Map<string, VideoEntry>();
const keyOf = (id: string, rot: Rotation) => `${id}@${rot}`;
/** Playback position of videos whose element was dropped from the pool. */
const positions = new Map<string, number>();

/** Videos start muted unless the "start with sound" setting is on (M changes it too). */
export const prefersMuted = () => !getSettings().sound;
export const setMutedPref = (muted: boolean) => setSetting('sound', !muted);

export function videoFor(item: MediaItem): VideoEntry {
  const rot = rotationOf(item.id);
  const key = keyOf(item.id, rot);
  const hit = pool.get(key);
  if (hit) return hit;
  const el = document.createElement('video');
  el.preload = 'auto';
  el.playsInline = true;
  el.disablePictureInPicture = true;
  el.muted = prefersMuted();
  const resume = positions.get(item.id);
  if (resume) el.addEventListener('loadedmetadata', () => (el.currentTime = resume), { once: true });
  const entry: VideoEntry = { el, url: null, ready: Promise.resolve(), cssRotation: rot, dropped: false };
  const load = (file: Blob) => {
    if (entry.dropped) return;
    entry.url = URL.createObjectURL(file);
    el.src = entry.url;
  };
  if (rot && rotateSupport(item.file.name) === 'lossless') {
    entry.ready = rotateItemFile(item.id, item.file, rot).then(({ file, outcome }) => {
      if (outcome === 'rotated') entry.cssRotation = 0;
      load(file);
    });
  } else load(item.file);
  pool.set(key, entry);
  return entry;
}

/** Remember where a video was, for when it comes back (in a new element, e.g. after turning it). */
export function rememberPosition(id: string, el: HTMLVideoElement) {
  if (el.currentTime && !el.ended) positions.set(id, el.currentTime);
  else positions.delete(id);
}

function drop(key: string) {
  const e = pool.get(key);
  if (!e) return;
  e.dropped = true;
  e.el.pause();
  e.el.remove();
  e.el.removeAttribute('src');
  e.el.load();
  if (e.url) URL.revokeObjectURL(e.url);
  pool.delete(key);
}

/** Keep (and start buffering) elements for these videos; drop all others. */
export function retainVideos(items: MediaItem[]) {
  const keep = new Set(items.map((i) => keyOf(i.id, rotationOf(i.id))));
  for (const key of [...pool.keys()]) if (!keep.has(key)) drop(key);
  for (const it of items) videoFor(it);
}

// ---- the video on screen, for keyboard control ----

let active: HTMLVideoElement | null = null;
export const setActiveVideo = (el: HTMLVideoElement | null) => void (active = el);

export function seekVideoBy(seconds: number) {
  if (!active || !Number.isFinite(active.duration)) return;
  active.currentTime = Math.max(0, Math.min(active.duration, active.currentTime + seconds));
}
export function seekVideoTo(fraction: number) {
  if (!active || !Number.isFinite(active.duration)) return;
  active.currentTime = Math.max(0, Math.min(1, fraction)) * active.duration;
}
/** Play or pause the focused video; says which it did. */
export function toggleVideo(): 'play' | 'pause' | null {
  if (!active) return null;
  if (active.paused || active.ended) {
    if (active.ended) active.currentTime = 0;
    active.play().catch(() => {});
    return 'play';
  }
  active.pause();
  return 'pause';
}
/** Mute or unmute the focused video; says which it did. */
export function toggleVideoMute(): 'mute' | 'unmute' | null {
  if (!active) return null;
  active.muted = !active.muted;
  setMutedPref(active.muted);
  return active.muted ? 'mute' : 'unmute';
}
