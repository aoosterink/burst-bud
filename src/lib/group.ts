import { clockTime } from './format';
import type { Group, MediaItem } from './types';

/** Capture order: time, then folder, then file name (bursts often share a timestamp second). */
export function sortByCapture(items: MediaItem[]): MediaItem[] {
  return [...items].sort(
    (a, b) =>
      a.time - b.time ||
      a.folder.localeCompare(b.folder) ||
      a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
}

/**
 * Split media into bursts. Each folder is treated as its own sequence (e.g. a second
 * camera body), so two cameras firing at the same moment don't chop each other's bursts
 * apart. Within a folder, a new burst starts when the gap to the previous photo is greater
 * than `gapMs`. Videos are never grouped: each video is its own entry and ends any open
 * burst in its folder. Groups come out ordered by start time.
 *
 * Photos without a capture date in EXIF (camera clock never set, stripped metadata) have no
 * real time to split on, so they go into one "No date" group per folder, in file-name order,
 * after all dated groups.
 */
export function buildGroups(sorted: MediaItem[], gapMs: number): Group[] {
  const groups: Group[] = [];
  const open = new Map<string, Group>(); // folder -> burst still accepting frames
  const undated = new Map<string, MediaItem[]>(); // folder -> photos without a date

  for (const item of sorted) {
    if (item.kind === 'photo' && !item.exifTime) {
      const list = undated.get(item.folder) ?? [];
      list.push(item);
      undated.set(item.folder, list);
      continue;
    }
    if (item.kind === 'video') {
      groups.push({ id: `v:${item.id}`, kind: 'video', items: [item.id], start: item.time, end: item.time });
      open.delete(item.folder);
      continue;
    }
    let current = open.get(item.folder);
    if (!current || item.time - current.end > gapMs) {
      current = { id: `g:${item.id}`, kind: 'photo', items: [], start: item.time, end: item.time };
      groups.push(current);
      open.set(item.folder, current);
    }
    current.items.push(item.id);
    current.end = item.time;
  }

  const byName = (a: MediaItem, b: MediaItem) => a.name.localeCompare(b.name, undefined, { numeric: true });
  for (const folder of [...undated.keys()].sort((a, b) => a.localeCompare(b))) {
    const items = undated.get(folder)!.sort(byName);
    groups.push({
      id: `n:${items[0].id}`,
      kind: 'photo',
      items: items.map((i) => i.id),
      start: items.reduce((t, i) => Math.min(t, i.time), Infinity),
      end: items.reduce((t, i) => Math.max(t, i.time), -Infinity),
      undated: true,
    });
  }
  return groups;
}

/** Eyebrow for a group: "BURST 04", "VIDEO V2" or "NO DATE". */
export function groupTitle(g: Group, label = '') {
  if (g.undated) return 'NO DATE';
  return g.kind === 'video' ? `VIDEO ${label}` : `BURST ${label}`;
}

/** When a group was shot, for display. Undated groups have no time to show. */
export const groupWhen = (g: Group) => (g.undated ? 'Unknown time' : clockTime(g.start));
