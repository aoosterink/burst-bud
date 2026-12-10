import { useEffect, useRef, useState } from 'react';
import { APP_VERSION, CHANGELOG, releasesSince, type Change, type Release } from '../changelog';
import { MiniStage, SHORTCUT_DEMOS, press, useDemo, type Demo } from './ShortcutsOverlay';
import { SettingsScene, VersionScene } from './ChangelogScenes';
import { VideoDemo } from './VideoDemo';
import { act, LAST_VISIT_KEY, preview, type Place } from '../lib/analytics';
import { DEV_OVERRIDE_KEY } from '../lib/analytics/gates';

const SEEN_KEY = 'burst:seen-version';
/** The last version before the changelog existed: people who used the app then have other burst: keys. */
const BEFORE_CHANGELOG = '0.3.0';

/**
 * Which releases to show on load. A first visit shows nothing (everything is new) and just
 * remembers the version; someone back after an update sees what changed since their last visit.
 */
function unseenOnLoad(): Release[] {
  try {
    let seen = localStorage.getItem(SEEN_KEY);
    if (!seen) {
      // The analytics keys are written on every first visit before this runs: they don't count.
      const usedBefore = Object.keys(localStorage).some((k) => k.startsWith('burst:') && k !== LAST_VISIT_KEY && k !== DEV_OVERRIDE_KEY);
      if (!usedBefore) {
        localStorage.setItem(SEEN_KEY, APP_VERSION);
        return [];
      }
      seen = BEFORE_CHANGELOG;
    }
    return releasesSince(seen);
  } catch {
    return [];
  }
}

const markSeen = () => {
  try {
    localStorage.setItem(SEEN_KEY, APP_VERSION);
  } catch {
    /* storage blocked */
  }
};

/** Open the full changelog (from the settings panel or the version on the home screen). A window
 *  event rather than a module variable, so it still reaches the dialog after a hot reload. */
const OPEN_EVENT = 'burst:open-changelog';
export const openChangelog = (place: Place) => {
  act('whats_new_open', place);
  window.dispatchEvent(new Event(OPEN_EVENT));
};

/** A changelog preview: a looping demo in the miniature timeline, or a scene built from the real UI. */
type Preview = { demo: Demo } | { scene: () => React.ReactElement };

/** Previews made for changelog lines; lines can also name any shortcut demo by its id. */
const PREVIEWS: Record<string, Preview> = {
  restore: {
    demo: {
      // The archived state first, then the pointer comes to the restore end and clicks it.
      start: { kept: [3], sweep: 'gone', restore: { n: 8, down: false, pointer: false } },
      length: 6400,
      steps: [
        [1000, { restore: { n: 8, down: false, pointer: true } }],
        [2000, { restore: { n: 8, down: true, pointer: true } }],
        [2350, { sweep: 'none', restore: { n: 0, down: false, pointer: false }, toast: 'Restored 8 photos' }],
        [5000, { toast: null }],
      ],
    },
  },
  'kept-vs-current': {
    demo: {
      start: { kept: [4], frame: 2 },
      length: 5200,
      steps: [...press(600, '→', { frame: 3 }), ...press(1300, '→', { frame: 4 }), ...press(2600, '→', { frame: 5 }), ...press(3400, '←', { frame: 4 }), [4400, { frame: 2 }]],
    },
  },
  'no-date': {
    demo: {
      start: { label: 'BURST 12', frame: 4 },
      length: 5000,
      steps: [...press(1000, '↓', { burst: 1, dir: 1, label: 'NO DATE', frame: 3 }), ...press(3300, '↑', { burst: 0, dir: -1, label: 'BURST 12', frame: 4 })],
    },
  },
  settings: { scene: SettingsScene },
  video: { scene: () => <VideoDemo /> },
  version: { scene: VersionScene },
};

export const previewFor = (id?: string): Preview | undefined => {
  if (!id) return undefined;
  if (PREVIEWS[id]) return PREVIEWS[id];
  return SHORTCUT_DEMOS[id] && { demo: SHORTCUT_DEMOS[id] };
};

interface Item {
  key: string;
  version: string;
  title: string;
  summary?: string;
  detail?: string;
  preview?: Preview;
}

/** Lines with a detail or a preview get a row you can open; plain ones are listed as they are. */
const toItem = (r: Release, c: Change, i: number): Item | null =>
  typeof c === 'string' || (!c.detail && !c.preview)
    ? null
    : { key: `${r.version}-${i}`, version: r.version, title: c.title, summary: c.summary, detail: c.detail, preview: previewFor(c.preview) };

export function WhatsNew() {
  const [shown, setShown] = useState<{ releases: Release[]; all: boolean } | null>(() => {
    const r = unseenOnLoad();
    return r.length ? { releases: r, all: false } : null;
  });

  // Opened by itself after an update.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!shown || shown.all || autoOpened.current) return;
    autoOpened.current = true;
    act('whats_new_open', 'auto', 'none');
  }, [shown]);

  useEffect(() => {
    const open = () => setShown({ releases: CHANGELOG, all: true });
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);

  if (!shown) return null;
  const close = () => {
    act('whats_new_close', 'whatsnew');
    markSeen();
    setShown(null);
  };
  return <WhatsNewDialog releases={shown.releases} all={shown.all} onClose={close} />;
}

function WhatsNewDialog({ releases, all, onClose }: { releases: Release[]; all: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const first = releases.flatMap((r) => r.changes.map((c, i) => toItem(r, c, i))).find(Boolean) ?? null;
  const [active, setActiveItem] = useState<Item | null>(first);
  /** Looked at (hover, focus or click): counted once per change of item. */
  const setActive = (item: Item) => {
    if (item.key !== active?.key) preview(`wn:${item.key}`);
    setActiveItem(item);
  };

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="sc-panel whats-new"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="whats-new-title"
    >
      <header className="sc-head">
        <h2 id="whats-new-title">{all ? 'Changelog' : 'What’s new'}</h2>
        <button className={all ? 'btn subtle' : 'primary'} onClick={onClose} autoFocus>
          {all ? 'Close' : 'Got it'}
        </button>
      </header>
      <div className="sc-body">
        <ul className="sc-list">
          {releases.map((r) => (
            <li key={r.version}>
              <span className="sc-group">
                {r.version}
                <span>{formatDate(r.date)}</span>
              </span>
              <ul>
                {r.changes.map((c, i) => {
                  const item = toItem(r, c, i);
                  if (!item) return <li key={i} className="wn-plain">{typeof c === 'string' ? c : c.title}</li>;
                  return (
                    <li key={i}>
                      <button className={`sc-item wn-item${item.key === active?.key ? ' on' : ''}`} onMouseEnter={() => setActive(item)} onFocus={() => setActive(item)} onClick={() => {
                          setActive(item);
                          // Stacked on a phone: the preview sits above the list, so bring it into view.
                          if (matchMedia('(max-width: 760px)').matches) ref.current?.querySelector('.sc-body')?.scrollTo({ top: 0, behavior: 'smooth' });
                        }}>
                        <span className="sc-label">
                          {item.title}
                          {item.summary && <span className="muted">{item.summary}</span>}
                        </span>
                        {item.preview && <PlayMark />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
        {active ? <Preview item={active} key={active.key} /> : <div className="sc-preview" />}
      </div>
    </dialog>
  );
}

function Preview({ item }: { item: Item }) {
  return (
    <div className={`sc-preview wn-preview${item.preview ? '' : ' text-only'}`} aria-live="polite">
      {item.preview && ('demo' in item.preview ? <DemoStage demo={item.preview.demo} /> : <item.preview.scene />)}
      <div className="wn-caption">
        <span className="wn-version">{item.version}</span>
        <strong>{item.title}</strong>
        {item.detail && <p>{item.detail}</p>}
      </div>
    </div>
  );
}

function DemoStage({ demo }: { demo: Demo }) {
  const mini = useDemo(demo);
  return (
    <div aria-hidden>
      <MiniStage mini={mini} help={false} showBurst={false} />
    </div>
  );
}

const PlayMark = () => (
  <svg className="wn-play" width="12" height="12" viewBox="0 0 12 12" aria-label="Has a preview">
    <path d="M3.5 2.2v7.6L9.7 6z" fill="currentColor" />
  </svg>
);

const formatDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
