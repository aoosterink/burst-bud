import { useEffect, useRef, useState } from 'react';

/**
 * ↻ turns the whole burst a quarter turn clockwise; ⌥-click turns only this photo. The ▾
 * menu lists every option with its key. For a video or a single photo there is only "this".
 */
export function RotateButton({ what, single, onRotate }: { what: 'photo' | 'video'; single: boolean; onRotate: (quarterTurns: 1 | -1, onlyThis: boolean) => void }) {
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

  const pick = (q: 1 | -1, onlyThis: boolean) => {
    setOpen(false);
    onRotate(q, onlyThis);
  };
  const items: Array<[string, string, 1 | -1, boolean]> = single
    ? [
        ['Rotate clockwise', 'R', 1, false],
        ['Rotate counter-clockwise', '⇧R', -1, false],
      ]
    : [
        ['Rotate burst clockwise', 'R', 1, false],
        ['Rotate burst counter-clockwise', '⇧R', -1, false],
        [`Only this ${what}, clockwise`, '⌥R', 1, true],
        [`Only this ${what}, counter-clockwise`, '⌥⇧R', -1, true],
      ];

  return (
    <div className={`rotate${open ? ' open' : ''}`} ref={wrap}>
      <button
        className="btn rotate-main"
        onClick={(e) => onRotate(1, !single && e.altKey)}
        title={single ? `Rotate this ${what} clockwise (R)` : `Rotate the burst clockwise (R). ⌥-click: only this ${what}`}
        aria-label={single ? `Rotate ${what} clockwise` : 'Rotate burst clockwise'}
      >
        <RotateIcon />
      </button>
      <button className="btn rotate-more" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} aria-label="More ways to rotate" title="More ways to rotate">
        <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 6.5 5 3.5l3 3" />
        </svg>
      </button>
      {open && (
        <div className="rotate-menu" role="menu">
          {items.map(([label, key, q, only]) => (
            <button key={label} role="menuitem" onClick={() => pick(q, only)}>
              <span className={q < 0 ? 'ccw' : undefined}>
                <RotateIcon />
              </span>
              {label}
              <kbd>{key}</kbd>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function RotateIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13.5 8A5.5 5.5 0 1 1 11.6 3.8" />
      <path d="M13.5 2v3.5H10" />
    </svg>
  );
}
