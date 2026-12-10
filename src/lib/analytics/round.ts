/** Every count, size and duration leaves the browser rounded to 2 significant figures: 37 → 37, 1,234 → 1,200. */
export function round2(n: number): number {
  if (!Number.isFinite(n) || n === 0) return 0;
  const mag = Math.floor(Math.log10(Math.abs(n))) - 1;
  const f = 10 ** mag;
  // Correct float noise (0.1 * 43 = 4.300000000000001).
  return Number((Math.round(n / f) * f).toPrecision(2));
}

/** Round the values of a name → count map. */
export const roundCounts = (m: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k, round2(v)]));

export function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export type DaysBucket = 'first' | '0' | '1' | '2-3' | '4-7' | '8-14' | '15-30' | '31-90' | '90+';

/** Local calendar date, `2026-12-10`. Only the date is ever stored, never the time. */
export const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Days since the stored last-visit date, bucketed. Anything unreadable counts as a first visit. */
export function daysBucket(last: string | null, today: string): DaysBucket {
  const m = last?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const t = today.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m || !t) return 'first';
  const days = Math.round((Date.UTC(+t[1], +t[2] - 1, +t[3]) - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86_400_000);
  if (days < 0) return 'first';
  if (days <= 1) return String(days) as '0' | '1';
  if (days <= 3) return '2-3';
  if (days <= 7) return '4-7';
  if (days <= 14) return '8-14';
  if (days <= 30) return '15-30';
  if (days <= 90) return '31-90';
  return '90+';
}
