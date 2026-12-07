export const pad2 = (n: number) => String(n).padStart(2, '0');

export function clockTime(ms: number, withMs = false) {
  const d = new Date(ms);
  const base = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  return withMs ? `${base}.${String(d.getMilliseconds()).padStart(3, '0')}` : base;
}

export function shortDate(ms: number) {
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** A span of time: "4.2 s", "45 s", "12 m 5 s", "3 h 20 m", "2 d 4 h" (the two largest units). */
export function duration(ms: number) {
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const units: Array<[string, number]> = [
    ['d', Math.floor(s / 86400)],
    ['h', Math.floor((s % 86400) / 3600)],
    ['m', Math.floor((s % 3600) / 60)],
    ['s', s % 60],
  ];
  const first = units.findIndex(([, n]) => n > 0);
  return units
    .slice(first, first + 2)
    .filter(([, n]) => n > 0)
    .map(([u, n]) => `${n} ${u}`)
    .join(' ');
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Gap presets for the − / + control, in ms. */
export const GAP_STEPS = [100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 30000, 60000, 120000, 300000, 600000, 900000, 1800000];
/** Longest gap you can set: 30 minutes. */
export const GAP_MAX = 1_800_000;

export function stepGap(current: number, dir: 1 | -1) {
  if (dir === 1) return GAP_STEPS.find((s) => s > current) ?? current;
  return [...GAP_STEPS].reverse().find((s) => s < current) ?? current;
}
