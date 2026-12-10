import { useCallback, useSyncExternalStore } from 'react';
import { reportLater } from './analytics/later';

/**
 * Light / dark mode. The choice ('system' follows the OS) lives in localStorage; the resolved theme is
 * set as data-theme on <html>, which the colour tokens in index.css key off. index.html runs the same
 * resolution inline before first paint so there's no flash of the wrong theme.
 */
export type ThemePref = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'burst:theme';
const ORDER: ThemePref[] = ['system', 'light', 'dark'];
const media = () => window.matchMedia('(prefers-color-scheme: light)');

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch (e) {
    reportLater(e, { message: 'Reading the theme failed', fingerprint: 'storage:theme-read' });
    return 'system';
  }
}

const resolve = (pref: ThemePref): Theme => (pref === 'system' ? (media().matches ? 'light' : 'dark') : pref);

const listeners = new Set<() => void>();
let pref: ThemePref = readPref();

function apply() {
  document.documentElement.dataset.theme = resolve(pref);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

// Follow the OS while the choice is 'system'.
media().addEventListener('change', () => {
  if (pref === 'system') apply();
});

export function setThemePref(next: ThemePref) {
  pref = next;
  try {
    if (next === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, next);
  } catch (e) {
    // Storage blocked: the choice lasts for this visit.
    reportLater(e, { message: 'Saving the theme failed', fingerprint: 'storage:theme-write' });
  }
  apply();
}

export function useTheme() {
  const current = useSyncExternalStore(subscribe, () => pref);
  const resolved = useSyncExternalStore(subscribe, () => resolve(pref));
  const cycle = useCallback(() => setThemePref(ORDER[(ORDER.indexOf(pref) + 1) % ORDER.length]), []);
  return { pref: current, theme: resolved, cycle };
}
