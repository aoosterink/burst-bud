/**
 * What changed, newest first. The first entry is the version the app reports (it must match
 * package.json; a test checks). People who used an earlier version see every entry newer than
 * the one they last saw, once, in the "What's new" dialog.
 *
 * Between production deploys, add each user-facing change to the top entry. When a deploy has
 * shipped it, the next change starts a new entry (and bumps package.json). Write for the person
 * using the app, one short line per feature; small tweaks go under "Small UX fixes and polish".
 */
export interface Release {
  version: string;
  /** yyyy-mm-dd */
  date: string;
  changes: string[];
}

export const CHANGELOG: Release[] = [
  {
    version: '0.4.0',
    date: '2026-12-07',
    changes: [
      'Rotate photos and videos; saved copies come out turned.',
      'Settings for video playback and rotating.',
      'Videos play with their own controls and start instantly.',
      'Restore archived photos right from the burst.',
      'Clearer difference between kept photos and the one you’re on.',
      'Photos without a capture date get their own group.',
      'Version number and this “What’s new” window.',
      'Small UX fixes and polish.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-01',
    changes: ['Light and dark mode.', 'Time between bursts on the timeline.', 'Small UX fixes and polish.'],
  },
  {
    version: '0.2.0',
    date: '2026-11-21',
    changes: ['Bigger photos, zoom, focus mode and full screen.'],
  },
  {
    version: '0.1.0',
    date: '2026-11-18',
    changes: ['First version: cull action photo bursts in the browser and save your keepers.'],
  },
];

export const APP_VERSION = CHANGELOG[0].version;

/** -1, 0 or 1, comparing dotted version numbers. */
export function compareVersions(a: string, b: string) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** Releases newer than the one last seen, newest first. */
export const releasesSince = (seen: string) => CHANGELOG.filter((r) => compareVersions(r.version, seen) > 0);
