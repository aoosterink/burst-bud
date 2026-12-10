import { useEffect, useRef, useState } from 'react';
import { setSetting, useSettings, type Settings } from '../lib/settings';
import { APP_VERSION } from '../changelog';
import { openChangelog } from './WhatsNew';
import { act, type Place } from '../lib/analytics';
import { openPrivacy } from '../lib/privacy';

const ROWS: Array<{ key: keyof Settings; label: string; hint: string; section?: string; action?: string }> = [
  { key: 'autoplay', section: 'Videos', label: 'Play videos automatically', hint: 'As soon as you get to one. Off: press P or click to play', action: 'setting_autoplay' },
  { key: 'sound', label: 'Start videos with sound', hint: 'M mutes and unmutes, and changes this too', action: 'setting_sound' },
  { key: 'rotateOne', section: 'Rotate', label: 'Rotate only the photo you’re on', hint: 'R turns just this one; ⌥R turns the whole burst. Off: the other way round', action: 'setting_rotate_one' },
  { key: 'shareStats', section: 'Privacy', label: 'Share anonymous stats', hint: 'Helps me see what to fix. Never your files or their names.' },
];

/** Gear button with the viewer's settings (kept in this browser). */
export function SettingsMenu({ place }: { place: Place }) {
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
      <button className="icon-btn" onClick={() => {
          if (!open) act('settings_open', place);
          setOpen(!open);
        }} aria-haspopup="dialog" aria-expanded={open} aria-pressed={open} title="Settings" aria-label="Settings">
        <GearIcon />
      </button>
      {open && <SettingsPanel onWhatsNew={() => setOpen(false)} />}
    </div>
  );
}

export function GearIcon() {
  return (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12.86 8.60 L14.53 9.48 L13.67 11.57 L11.86 11.01 L11.01 11.86 L11.57 13.67 L9.48 14.53 L8.60 12.86 L7.40 12.86 L6.52 14.53 L4.43 13.67 L4.99 11.86 L4.14 11.01 L2.33 11.57 L1.47 9.48 L3.14 8.60 L3.14 7.40 L1.47 6.52 L2.33 4.43 L4.14 4.99 L4.99 4.14 L4.43 2.33 L6.52 1.47 L7.40 3.14 L8.60 3.14 L9.48 1.47 L11.57 2.33 L11.01 4.14 L11.86 4.99 L13.67 4.43 L14.53 6.52 L12.86 7.40Z" />
          <circle cx="8" cy="8" r="2.1" />
        </svg>
  );
}

/** The panel under the gear (also shown, inert, in the changelog). */
export function SettingsPanel({ onWhatsNew }: { onWhatsNew?: () => void }) {
  const settings = useSettings();
  return (
        <div className="settings-panel" role="dialog" aria-label="Settings">
          {ROWS.map((r) => [
            r.section && <span key={r.section} className="settings-title">{r.section}</span>,
            <button key={r.key} className={`switch settings-row${settings[r.key] ? ' on' : ''}`} role="switch" aria-checked={settings[r.key]} onClick={() => {
              if (r.action) act(r.action, 'settings');
              setSetting(r.key, !settings[r.key]);
            }}>
              <span className="switch-track" aria-hidden>
                <span className="switch-thumb" />
              </span>
              <span className="settings-label">
                {r.label}
                <span className="muted">{r.hint}</span>
              </span>
            </button>,
          ])}
          <p className="settings-foot muted">
            <span>Saved in this browser.</span>
            <span className="settings-version">v{APP_VERSION}</span>
            <button
              className="link"
              onClick={() => {
                onWhatsNew?.();
                openPrivacy();
              }}
            >
              Privacy
            </button>
            <button
              className="link"
              onClick={() => {
                onWhatsNew?.();
                openChangelog('settings');
              }}
            >
              What’s new
            </button>
          </p>
        </div>
  );
}
