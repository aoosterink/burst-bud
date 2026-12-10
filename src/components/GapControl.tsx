import { useEffect, useState } from 'react';
import { GAP_MAX, stepGap } from '../lib/format';
import { act, type Place } from '../lib/analytics';

interface Props {
  valueMs: number;
  onChange: (ms: number) => void;
  label?: string;
  /** Show the "gap between two photo stacks" icon. */
  icon?: boolean;
  className?: string;
  /** Where it sits, for the usage stats. */
  place: Place;
}

/** Two photo stacks with a double arrow between them: the gap that splits groups. */
export function GapIcon() {
  return (
    <svg className="gap-icon" viewBox="0 0 26 16" width="26" height="16" aria-hidden="true">
      <g fill="currentColor">
        <rect x="0.5" y="4.5" width="2" height="7" rx="0.6" opacity="0.55" />
        <rect x="3.5" y="2.5" width="3.5" height="11" rx="0.8" />
        <rect x="19" y="2.5" width="3.5" height="11" rx="0.8" />
        <rect x="23.5" y="4.5" width="2" height="7" rx="0.6" opacity="0.55" />
      </g>
      <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9.5 8h7" />
        <path d="M11.3 6.2 9.5 8l1.8 1.8M14.7 6.2 16.5 8l-1.8 1.8" />
      </g>
    </svg>
  );
}

/** Whole minutes show as minutes ("5" min); anything else in seconds ("1.5" s). */
const inMinutes = (ms: number) => ms >= 60_000 && ms % 60_000 === 0;
const fmt = (ms: number) => String(inMinutes(ms) ? ms / 60_000 : Math.round(ms) / 1000);

/** "90", "1.5", "2m", "2 min", "30s": a bare number is read in the unit shown next to it. */
function parse(text: string, minutes: boolean): number | null {
  const m = text.trim().replace(',', '.').match(/^(\d*\.?\d+)\s*(s|sec|m|min)?$/i);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2]?.toLowerCase();
  const asMin = unit ? unit.startsWith('m') : minutes;
  return n > 0 ? n * (asMin ? 60_000 : 1000) : null;
}

/** "Gap between groups": type a value in seconds, or nudge it with − / +. */
export function GapControl({ valueMs, onChange, label, icon, className = '', place }: Props) {
  const [text, setText] = useState(fmt(valueMs));
  useEffect(() => setText(fmt(valueMs)), [valueMs]);

  const change = (action: 'gap_shorter' | 'gap_longer' | 'gap_typed' | 'gap_stepped', to: number) => {
    act(action, place, undefined, { from_ms: valueMs, to_ms: to });
    onChange(to);
  };

  function commit() {
    const ms = parse(text, inMinutes(valueMs));
    const to = ms === null ? null : Math.round(Math.min(GAP_MAX, Math.max(10, ms)));
    if (to !== null && to !== valueMs) change('gap_typed', to);
    setText(fmt(valueMs));
  }

  return (
    <div
      className={`stepper ${className}`}
      role="group"
      aria-label="Gap between groups"
      title="A new group starts when the time between two photos is longer than this"
    >
      {icon && <GapIcon />}
      {label && <span className="stepper-label">{label}</span>}
      <button type="button" onClick={() => change('gap_shorter', stepGap(valueMs, -1))} aria-label="Shorter gap">−</button>
      <label className="gap-field">
        <input
          inputMode="decimal"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              if (text !== fmt(valueMs)) act('gap_reverted', place);
              setText(fmt(valueMs));
              (e.target as HTMLInputElement).blur();
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              change('gap_stepped', stepGap(valueMs, e.key === 'ArrowUp' ? 1 : -1));
            }
          }}
          aria-label={`Gap between groups in ${inMinutes(valueMs) ? 'minutes' : 'seconds'}`}
        />
        <span>{inMinutes(valueMs) ? 'min' : 's'}</span>
      </label>
      <button type="button" onClick={() => change('gap_longer', stepGap(valueMs, 1))} aria-label="Longer gap">+</button>
    </div>
  );
}
