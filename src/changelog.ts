/**
 * What changed, newest first. People who used an earlier version see every entry newer than the
 * one they last saw, once, in the "What's new" dialog.
 *
 * Between production deploys, add each user-facing change to the top entry. When a deploy has
 * shipped it, the next change starts a new entry (and bumps package.json to match). A patch
 * release with nothing to tell (polish, fixes) bumps only the patch version in package.json and
 * gets no entry. Write for the person using the app, one short line per feature; small tweaks
 * go under "Small UX fixes and polish".
 */
/**
 * One line in a release. A plain string is just the line. Bigger changes get a short `title`
 * (a few words) with a one-line `summary` under it in the list, a `detail` (a sentence or two
 * shown beside the list) and, where seeing it helps, a `preview`: the id of a shortcut demo, or
 * of a demo or real-UI scene in WhatsNew's PREVIEWS.
 */
export type Change =
  | string
  | {
      title: string;
      /** One line under the title in the list. */
      summary?: string;
      detail?: string;
      preview?: string;
    };

export interface Release {
  version: string;
  /** yyyy-mm-dd */
  date: string;
  changes: Change[];
}

export const CHANGELOG: Release[] = [
  {
    version: '0.5.0',
    date: '2026-12-10',
    changes: [
      {
        title: 'Anonymous stats',
        summary: 'Helps me see what to fix; never your files',
        detail: 'Burst Bud now sends anonymous usage stats and error reports, so I can see what breaks and what to improve. Never your files or their names. Settings → Privacy says exactly what is sent, and the switch there turns it off.',
      },
    ],
  },
  {
    version: '0.4.0',
    date: '2026-12-07',
    changes: [
      {
        title: 'Rotate',
        summary: 'Turn photos and videos; copies save turned',
        detail: 'R turns the whole burst a quarter turn, ⇧R the other way, ⌥R only the photo you’re on. A setting swaps them, so R turns just the one photo. Saved copies come out turned.',
        preview: 'rotate',
      },
      {
        title: 'Settings',
        summary: 'Video playback, sound and what R rotates',
        detail: 'Open the cogwheel in the top bar to choose whether videos play as soon as you get to them, whether they start with sound, and what R rotates.',
        preview: 'settings',
      },
      {
        title: 'Video player',
        summary: 'Own controls, starts instantly',
        detail: 'Click or press P to play and pause, ← and → jump 5 seconds, M turns the sound on and off.',
        preview: 'video',
      },
      {
        title: 'Restore in the burst',
        summary: 'Bring archived photos back in one click',
        detail: 'When part of a burst is archived, the archive button gets a small restore end that brings those photos back.',
        preview: 'restore',
      },
      {
        title: 'Kept vs. current',
        summary: 'Clearer which photos you’ve kept',
        detail: 'Kept photos get the yellow outline and glow. The photo you’re on has a quiet outline until you keep it.',
        preview: 'kept-vs-current',
      },
      {
        title: 'No date group',
        summary: 'Undated photos gather at the end',
        detail: 'Screenshots and exports without a capture date no longer land in the middle of the timeline. They gather in a “No date” group at the end.',
        preview: 'no-date',
      },
      {
        title: 'Version and What’s new',
        summary: 'See what changed in each release',
        detail: 'Tap the version number on the home screen, or What’s new in settings, to see every release again.',
        preview: 'version',
      },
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
    changes: [{ title: 'Bigger photos', summary: 'Zoom, focus mode and full screen', detail: 'Z zooms to 100%, F hides the bars so the photo gets the room, ⇧F goes full screen.', preview: 'focus' }],
  },
  {
    version: '0.1.0',
    date: '2026-11-18',
    changes: ['First version: cull action photo bursts in the browser and save your keepers.'],
  },
];

/** The running version (package.json). A patch release can ship without its own entry, so it may be newer than CHANGELOG[0]. */
export const APP_VERSION = __APP_VERSION__;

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

export const changeTitle = (c: Change) => (typeof c === 'string' ? c : c.title);
