import { useEffect, useRef, useState } from 'react';
import { APP_VERSION, CHANGELOG, releasesSince, type Release } from '../changelog';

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
      const usedBefore = Object.keys(localStorage).some((k) => k.startsWith('burst:'));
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
export const openChangelog = () => window.dispatchEvent(new Event(OPEN_EVENT));

export function WhatsNew() {
  const [shown, setShown] = useState<{ releases: Release[]; all: boolean } | null>(() => {
    const r = unseenOnLoad();
    return r.length ? { releases: r, all: false } : null;
  });

  useEffect(() => {
    const open = () => setShown({ releases: CHANGELOG, all: true });
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);

  if (!shown) return null;
  const close = () => {
    markSeen();
    setShown(null);
  };
  return <WhatsNewDialog releases={shown.releases} all={shown.all} onClose={close} />;
}

function WhatsNewDialog({ releases, all, onClose }: { releases: Release[]; all: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="confirm whats-new"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="whats-new-title"
    >
      <h2 id="whats-new-title">{all ? 'Changelog' : 'What’s new in Burst Bud'}</h2>
      <div className="whats-new-list">
        {releases.map((r) => (
          <section key={r.version}>
            <h3>
              {r.version} <span className="muted">{formatDate(r.date)}</span>
            </h3>
            <ul>
              {r.changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className="confirm-actions">
        <button className="primary" onClick={onClose} autoFocus>
          {all ? 'Close' : 'Got it'}
        </button>
      </div>
    </dialog>
  );
}

const formatDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
