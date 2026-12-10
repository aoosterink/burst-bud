import { useSyncExternalStore } from 'react';
import { reportLater } from './analytics/later';

/**
 * The viewer's own settings, kept in this browser (localStorage), not per shoot.
 *  - autoplay: a video starts playing as soon as you get to it
 *  - sound: videos start with sound. M (mute) changes this too, so a mute is remembered.
 *  - archiveOne (developer option): A archives only the photo you're on, ⇧A the rest of the burst
 *  - rotateOne: R turns only the photo you're on, and ⌥R the whole burst (instead of the other way round)
 *  - shareStats: send anonymous usage stats and error reports (see src/lib/analytics)
 */
export interface Settings {
  autoplay: boolean;
  sound: boolean;
  rotateOne: boolean;
  archiveOne: boolean;
  shareStats: boolean;
}

const KEY = 'burst:settings';
/** Before settings existed, the mute choice was stored on its own. */
const OLD_MUTED_KEY = 'burst:muted';
const DEFAULTS: Settings = { autoplay: true, sound: true, rotateOne: false, archiveOne: false, shareStats: true };

function read(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (saved && typeof saved === 'object') {
      return {
        autoplay: typeof saved.autoplay === 'boolean' ? saved.autoplay : DEFAULTS.autoplay,
        sound: typeof saved.sound === 'boolean' ? saved.sound : DEFAULTS.sound,
        rotateOne: typeof saved.rotateOne === 'boolean' ? saved.rotateOne : DEFAULTS.rotateOne,
        archiveOne: typeof saved.archiveOne === 'boolean' ? saved.archiveOne : DEFAULTS.archiveOne,
        shareStats: typeof saved.shareStats === 'boolean' ? saved.shareStats : DEFAULTS.shareStats,
      };
    }
    return { ...DEFAULTS, sound: localStorage.getItem(OLD_MUTED_KEY) !== '1' };
  } catch (e) {
    reportLater(e, { message: 'Reading the settings failed', fingerprint: 'storage:settings-read' });
    return DEFAULTS;
  }
}

let settings = read();
const listeners = new Set<() => void>();

export const getSettings = () => settings;

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  if (settings[key] === value) return;
  settings = { ...settings, [key]: value };
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
    localStorage.removeItem(OLD_MUTED_KEY);
  } catch (e) {
    // Storage blocked: the choice lasts for this visit.
    reportLater(e, { message: 'Saving the settings failed', fingerprint: 'storage:settings-write' });
  }
  listeners.forEach((l) => l());
}

export function subscribeSettings(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export const useSettings = () => useSyncExternalStore(subscribeSettings, getSettings);
