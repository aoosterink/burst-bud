import catalogue from './catalogue.gen.json' with { type: 'json' };
import { LEAK_PATTERNS } from './scrub';

/**
 * The four rules every outgoing payload must pass, shared by the unit tests and the browser smoke test:
 *  1. no `CANARY_` string (the test shoot's names all carry it);
 *  2. nothing path-, file-name- or IP-shaped;
 *  3. only events and properties from docs/event-catalogue.md;
 *  4. no cookies, and no storage beyond the app's own `burst:` keys (analytics adds only
 *     burst:settings and burst:last-visit).
 */

export interface SentEvent {
  event: string;
  properties: Record<string, unknown>;
}

/** Addresses and the user agent are URL- and version-shaped by nature; they're checked for names only (rule 1). */
const SHAPE_EXEMPT = new Set(['$current_url', '$referrer', '$referring_domain', '$host', '$pathname', '$raw_user_agent', '$lib_custom_api_host', '$timezone']);

const events = new Set(catalogue.events);
const props = new Set(catalogue.props);
const actions = new Set(catalogue.actions);
const places = new Set(catalogue.places);
const inputs = new Set(catalogue.inputs);
const seekMethods = new Set(catalogue.seekMethods);
const visitEnd = new Set(catalogue.visitEnd);

const validInput = (i: string) => inputs.has(i) || (i.startsWith('key:') && i.length > 4 && i.length <= 24 && !/\s/.test(i));

function strings(v: unknown, path: string, out: Array<[string, string]>) {
  if (typeof v === 'string') out.push([path, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      out.push([`${path}{key}`, k]);
      strings(x, `${path}.${k}`, out);
    }
  }
}

export function checkEvent(e: SentEvent): string[] {
  const problems: string[] = [];
  const where = (p: string) => `${e.event}: ${p}`;

  // 1. canary
  if (/canary_/i.test(JSON.stringify(e))) problems.push(where('contains a CANARY_ name'));

  // 2. shapes
  for (const [k, v] of Object.entries(e.properties ?? {})) {
    if (SHAPE_EXEMPT.has(k)) continue;
    const found: Array<[string, string]> = [];
    strings(v, k, found);
    for (const [p, s] of found) {
      // The app's own script URLs in stack frames are fine (source maps need them).
      if (/\.filename$/.test(p) && /^(https?:\/\/|blob:)/.test(s)) continue;
      for (const [kind, re] of Object.entries(LEAK_PATTERNS)) if (re.test(s)) problems.push(where(`${p} looks like a ${kind}: ${s.slice(0, 80)}`));
    }
  }

  // 3. allowlist
  if (!events.has(e.event)) problems.push(where('event is not in the catalogue'));
  for (const k of Object.keys(e.properties ?? {})) if (!props.has(k)) problems.push(where(`property ${k} is not in the catalogue`));
  if (e.event === 'action_summary') {
    const p = e.properties;
    for (const key of Object.keys((p.actions as object) ?? {})) {
      const [a, pl, inp, ...rest] = key.split('·');
      if (rest.length || !actions.has(a) || !places.has(pl) || !validInput(inp ?? '')) problems.push(where(`action ${key} is not in the vocabulary`));
    }
    for (const m of Object.keys((p.seek as object) ?? {})) if (!seekMethods.has(m)) problems.push(where(`seek method ${m} is not in the catalogue`));
    if (p.visit_end !== undefined && !visitEnd.has(String(p.visit_end))) problems.push(where(`visit_end ${String(p.visit_end)} is not in the catalogue`));
  }
  return problems;
}

export interface StorageState {
  cookies: string[];
  localStorage: string[];
  sessionStorage: string[];
  indexedDB?: string[];
}

/** 4. Storage: no cookies, nothing outside the app's own keys (and its one database). */
export function checkStorage(s: StorageState): string[] {
  const problems: string[] = [];
  if (s.cookies.length) problems.push(`cookies set: ${s.cookies.join(', ')}`);
  for (const k of s.localStorage) if (!k.startsWith('burst:')) problems.push(`localStorage key ${k} is not the app's`);
  for (const k of s.sessionStorage) problems.push(`sessionStorage key ${k} set`);
  for (const d of s.indexedDB ?? []) if (d !== 'burst') problems.push(`IndexedDB database ${d} is not the app's`);
  return problems;
}

/** Storage keys the analytics code itself may write. */
export const ANALYTICS_STORAGE_KEYS = ['burst:settings', 'burst:last-visit'];
