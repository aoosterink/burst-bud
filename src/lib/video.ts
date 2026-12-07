import type { MediaItem } from './types';

/**
 * Video elements live in a small pool keyed by item id, outside React. The focused video and
 * its neighbouring videos keep an element with preload="auto", so arriving on a video can
 * start playback straight from buffered data; the player component only moves the element
 * into the stage. Leaving a video remembers where it was.
 */

interface Entry {
  el: HTMLVideoElement;
  url: string;
}

const pool = new Map<string, Entry>();
/** Playback position of videos whose element was dropped from the pool. */
const positions = new Map<string, number>();

const MUTED_KEY = 'burst:muted';
let mutedPref = (() => {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
})();

export const prefersMuted = () => mutedPref;
export function setMutedPref(muted: boolean) {
  mutedPref = muted;
  try {
    localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
  } catch {
    /* not essential */
  }
}

export function videoFor(item: MediaItem): HTMLVideoElement {
  const hit = pool.get(item.id);
  if (hit) return hit.el;
  const el = document.createElement('video');
  el.preload = 'auto';
  el.playsInline = true;
  el.disablePictureInPicture = true;
  el.muted = mutedPref;
  const url = URL.createObjectURL(item.file);
  const resume = positions.get(item.id);
  if (resume) el.addEventListener('loadedmetadata', () => (el.currentTime = resume), { once: true });
  el.src = url;
  pool.set(item.id, { el, url });
  return el;
}

function drop(id: string) {
  const e = pool.get(id);
  if (!e) return;
  e.el.pause();
  if (e.el.currentTime && !e.el.ended) positions.set(id, e.el.currentTime);
  else positions.delete(id);
  e.el.remove();
  e.el.removeAttribute('src');
  e.el.load();
  URL.revokeObjectURL(e.url);
  pool.delete(id);
}

/** Keep (and start buffering) elements for these videos; drop all others. */
export function retainVideos(items: MediaItem[]) {
  const keep = new Set(items.map((i) => i.id));
  for (const id of [...pool.keys()]) if (!keep.has(id)) drop(id);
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
export function toggleVideo() {
  if (!active) return;
  if (active.paused || active.ended) {
    if (active.ended) active.currentTime = 0;
    active.play().catch(() => {});
  } else active.pause();
}
export function toggleVideoMute() {
  if (!active) return;
  active.muted = !active.muted;
  setMutedPref(active.muted);
}
