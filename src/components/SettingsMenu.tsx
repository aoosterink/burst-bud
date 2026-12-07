import { useEffect, useRef, useState } from 'react';
import { setSetting, useSettings, type Settings } from '../lib/settings';

const ROWS: Array<{ key: keyof Settings; label: string; hint: string }> = [
  { key: 'autoplay', label: 'Play videos automatically', hint: 'As soon as you get to one. Off: press P or click to play' },
  { key: 'sound', label: 'Start videos with sound', hint: 'M mutes and unmutes, and changes this too' },
];

/** Gear button with the viewer's settings (kept in this browser). */
export function SettingsMenu() {
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);

  return (
    <div className="settings" ref={wrap}>
      <button className="icon-btn" onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open} aria-pressed={open} title="Settings" aria-label="Settings">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6" />
          <circle cx="10" cy="4.5" r="1.5" />
          <circle cx="6" cy="11.5" r="1.5" />
        </svg>
      </button>
      {open && (
        <div className="settings-panel" role="dialog" aria-label="Settings">
          <span className="settings-title">Videos</span>
          {ROWS.map((r) => (
            <button key={r.key} className={`switch settings-row${settings[r.key] ? ' on' : ''}`} role="switch" aria-checked={settings[r.key]} onClick={() => setSetting(r.key, !settings[r.key])}>
              <span className="switch-track" aria-hidden>
                <span className="switch-thumb" />
              </span>
              <span className="settings-label">
                {r.label}
                <span className="muted">{r.hint}</span>
              </span>
            </button>
          ))}
          <p className="settings-foot muted">Saved in this browser.</p>
        </div>
      )}
    </div>
  );
}
