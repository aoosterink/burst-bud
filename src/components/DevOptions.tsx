import { useEffect, useRef, useState } from 'react';
import { setSetting, useSettings } from '../lib/settings';
import { APP_VERSION } from '../changelog';
import { DEV_OVERRIDE_KEY } from '../lib/analytics/gates';

/**
 * Hidden developer options. Tap the Burst Bud logo (or the title on the import screen) five
 * times quickly to show a small floating button; it stays until you hide it from its panel.
 * Everything here is kept in this browser.
 */
const KEY = 'burst:dev';
const GUIDES_KEY = 'burst:dev-guides';
const SLOW_KEY = 'burst:dev-slow';
const TAPS = 5;
const WINDOW_MS = 1600;

const read = (k: string) => {
  try {
    return localStorage.getItem(k) === '1';
  } catch {
    return false;
  }
};
const write = (k: string, on: boolean) => {
  try {
    if (on) localStorage.setItem(k, '1');
    else localStorage.removeItem(k);
  } catch {
    /* storage blocked: lasts for this visit */
  }
};

export function DevOptions() {
  const [enabled, setEnabled] = useState(() => read(KEY));
  const [open, setOpen] = useState(false);
  const [guides, setGuides] = useState(() => read(GUIDES_KEY));
  const [slow, setSlow] = useState(() => read(SLOW_KEY));
  const sendStats = read(DEV_OVERRIDE_KEY);
  const [view, setView] = useState(() => viewport());
  const [flash, setFlash] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const { archiveOne } = useSettings();

  // Five quick taps on the logo turn the button on.
  useEffect(() => {
    let taps: number[] = [];
    const onClick = (e: MouseEvent) => {
      if (!(e.target as Element | null)?.closest?.('.logo, .import-show h1')) return;
      const now = performance.now();
      taps = [...taps.filter((t) => now - t < WINDOW_MS), now];
      if (taps.length < TAPS) return;
      taps = [];
      setEnabled(true);
      setOpen(true);
      setFlash(true);
      write(KEY, true);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dev-guides', enabled && guides);
  }, [enabled, guides]);

  // Slow motion: every running animation and transition plays at a fifth of its speed.
  useEffect(() => {
    if (!enabled || !slow) return;
    let raf = 0;
    const tick = () => {
      for (const a of document.getAnimations()) if (a.playbackRate === 1) a.playbackRate = 0.2;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      for (const a of document.getAnimations()) if (a.playbackRate === 0.2) a.playbackRate = 1;
    };
  }, [enabled, slow]);

  useEffect(() => {
    if (!open) return;
    const update = () => setView(viewport());
    update();
    const away = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('resize', update);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);

  if (!enabled) return null;

  const toggle = (k: string, v: boolean, set: (v: boolean) => void) => {
    set(v);
    write(k, v);
  };
  const hide = () => {
    setOpen(false);
    setEnabled(false);
    write(KEY, false);
  };
  const resetSettings = () => {
    for (const k of ['burst:settings', 'burst:theme', 'burst:muted', 'burst:seen-version', DEV_OVERRIDE_KEY]) localStorage.removeItem(k);
    location.reload();
  };
  const forgetEverything = async () => {
    if (!confirm('Forget the saved shoot, its local copies, all labels and settings, then reload?')) return;
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('burst')) localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
    await new Promise((r) => {
      const req = indexedDB.deleteDatabase('burst');
      req.onsuccess = req.onerror = req.onblocked = r;
    });
    try {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry('session-files', { recursive: true });
    } catch {
      /* nothing copied */
    }
    location.reload();
  };

  return (
    <div className="dev-fab-wrap" ref={wrap}>
      {open && (
        <div className="dev-panel" role="dialog" aria-label="Developer options">
          <span className="settings-title">Developer options</span>
          <DevSwitch label="Layout guides" hint="Outline the frame, slivers, neighbours and time labels" on={guides} onChange={(v) => toggle(GUIDES_KEY, v, setGuides)} />
          <DevSwitch label="A archives one photo" hint="A takes just the photo you’re on out of the burst; ⇧A archives the rest of the burst" on={archiveOne} onChange={(v) => setSetting('archiveOne', v)} />
          <DevSwitch label="Slow motion" hint="Every animation at a fifth of its speed" on={slow} onChange={(v) => toggle(SLOW_KEY, v, setSlow)} />
          <DevSwitch
            label="Send analytics"
            hint="Send stats and errors from localhost and previews, tagged dev (debug logs in the console). Reloads"
            on={sendStats}
            onChange={(v) => {
              write(DEV_OVERRIDE_KEY, v);
              location.reload();
            }}
          />
          <p className="dev-info muted">
            v{APP_VERSION} · {view} · {import.meta.env.MODE}
          </p>
          <div className="dev-actions">
            <button className="btn subtle" onClick={resetSettings}>Reset settings</button>
            <button className="btn subtle" onClick={forgetEverything}>Forget everything</button>
          </div>
          <button className="dev-hide muted" onClick={hide}>Hide developer options (tap the logo 5× to bring them back)</button>
        </div>
      )}
      <button className={`dev-fab${flash ? ' flash' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Developer options" title="Developer options" onAnimationEnd={() => setFlash(false)}>
        <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5M9 2.5l-2 11" />
        </svg>
      </button>
    </div>
  );
}

function DevSwitch({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={`switch settings-row${on ? ' on' : ''}`} role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className="switch-track" aria-hidden>
        <span className="switch-thumb" />
      </span>
      <span className="settings-label">
        {label}
        <span className="muted">{hint}</span>
      </span>
    </button>
  );
}

const viewport = () => `${innerWidth}×${innerHeight} @${devicePixelRatio}x`;
