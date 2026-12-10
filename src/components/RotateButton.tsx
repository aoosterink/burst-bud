import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSettings } from '../lib/settings';
import { act } from '../lib/analytics';

/**
 * ↻ turns the whole burst a quarter turn clockwise; ⌥-click turns only this photo (the
 * "rotate only the photo you're on" setting swaps the two). The ▾
 * menu lists every option with its key. For a video or a single photo there is only "this".
 */
export function RotateButton({ what, single, onRotate }: { what: 'photo' | 'video'; single: boolean; onRotate: (quarterTurns: 1 | -1, onlyThis: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const one = useSettings().rotateOne && !single;
  const wrap = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);

  // The menu lives on <body> (a narrow photo would clip it): above the button, right-aligned
  // to it, but never past the left edge of the window.
  useLayoutEffect(() => {
    if (!open || !wrap.current || !menu.current) return setPos(null);
    const r = wrap.current.getBoundingClientRect();
    setPos({ left: Math.max(8, r.right - menu.current.offsetWidth), bottom: window.innerHeight - r.top + 10 });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && !menu.current?.contains(e.target as Node) && setOpen(false);
    const close = () => setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);

  const pick = (q: 1 | -1, onlyThis: boolean) => {
    act('rotate_menu_item', 'stage');
    setOpen(false);
    onRotate(q, onlyThis);
  };
  const items: Array<[string, string, 1 | -1, boolean]> = single
    ? [
        ['Rotate clockwise', 'R', 1, false],
        ['Rotate counter-clockwise', '⇧R', -1, false],
      ]
    : [
        ['Rotate burst clockwise', one ? '⌥R' : 'R', 1, false],
        ['Rotate burst counter-clockwise', one ? '⌥⇧R' : '⇧R', -1, false],
        [`Only this ${what}, clockwise`, one ? 'R' : '⌥R', 1, true],
        [`Only this ${what}, counter-clockwise`, one ? '⇧R' : '⌥⇧R', -1, true],
      ];
  if (one) items.unshift(...items.splice(2, 2));

  return (
    <div className={`rotate${open ? ' open' : ''}`} ref={wrap}>
      <button
        className="btn rotate-main"
        onClick={(e) => onRotate(1, !single && e.altKey !== one)}
        title={single ? `Rotate this ${what} clockwise (R)` : one ? `Rotate this ${what} clockwise (R). ⌥-click: the whole burst` : `Rotate the burst clockwise (R). ⌥-click: only this ${what}`}
        aria-label={single || one ? `Rotate ${what} clockwise` : 'Rotate burst clockwise'}
      >
        <RotateIcon />
      </button>
      <button className="btn rotate-more" onClick={() => {
          if (!open) act('rotate_menu_open', 'stage');
          setOpen(!open);
        }} aria-haspopup="menu" aria-expanded={open} aria-label="More ways to rotate" title="More ways to rotate">
        <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 6.5 5 3.5l3 3" />
        </svg>
      </button>
      {open &&
        createPortal(
          <div className="rotate-menu" role="menu" ref={menu} style={pos ? { left: pos.left, bottom: pos.bottom } : { visibility: 'hidden' }}>
          {items.map(([label, key, q, only]) => (
            <button key={label} role="menuitem" onClick={() => pick(q, only)}>
              <span className={q < 0 ? 'ccw' : undefined}>
                <RotateIcon />
              </span>
              {label}
              <kbd>{key}</kbd>
            </button>
          ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function RotateIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1.5" y="7" width="7.5" height="7.5" rx="1.6" />
      <path d="M4.5 3.5h3.5a4.5 4.5 0 0 1 4.5 4.5v1.5" />
      <path d="M10.3 7.6 12.5 9.8l2.2-2.2" />
    </svg>
  );
}
