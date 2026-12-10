import { useTheme, type ThemePref } from '../lib/theme';
import { act, type Place } from '../lib/analytics';

const LABEL: Record<ThemePref, string> = { system: 'System', light: 'Light', dark: 'Dark' };
const NEXT: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' };

/** One button that cycles System → Light → Dark. */
export function ThemeToggle({ className = 'icon-btn', place }: { className?: string; place: Place }) {
  const { pref, theme, cycle } = useTheme();
  const now = pref === 'system' ? `System (${theme})` : LABEL[pref];
  return (
    <button
      className={className}
      onClick={() => {
        act('theme_cycle', place);
        cycle();
      }}
      title={`Theme: ${now}. Click for ${LABEL[NEXT[pref]]}.`}
      aria-label={`Theme: ${now}. Switch to ${LABEL[NEXT[pref]]}`}
    >
      <ThemeIcon pref={pref} />
    </button>
  );
}

function ThemeIcon({ pref }: { pref: ThemePref }) {
  const common = { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  if (pref === 'light')
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="2.8" />
        <path d="M8 1.5v1.3M8 13.2v1.3M1.5 8h1.3M13.2 8h1.3M3.4 3.4l.9.9M11.7 11.7l.9.9M3.4 12.6l.9-.9M11.7 4.3l.9-.9" />
      </svg>
    );
  if (pref === 'dark')
    return (
      <svg {...common}>
        <path d="M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1z" />
      </svg>
    );
  // System: a half-filled circle.
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 2.2a5.8 5.8 0 0 1 0 11.6z" fill="currentColor" stroke="none" />
    </svg>
  );
}
