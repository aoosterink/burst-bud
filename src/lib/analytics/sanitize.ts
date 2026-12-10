import catalogue from './catalogue.gen.json' with { type: 'json' };
import { scrub, scrubNamesOnly } from './scrub';

/**
 * The last stop before anything leaves the browser (PostHog's `before_send`), as an allowlist:
 *  - only events and properties named in docs/event-catalogue.md;
 *  - no File, Blob, folder handle, DOM node or other object that isn't plain data;
 *  - no person properties ($set and friends);
 *  - every string, key, message, exception value and stack frame through scrub().
 */

export const ALLOWED_EVENTS = new Set(catalogue.events);
export const ALLOWED_PROPS = new Set(catalogue.props);

/** Addresses PostHog adds: the path pattern would hit the URL itself, so they only get their names replaced. */
const URL_PROPS = new Set(['$current_url', '$referrer', '$referring_domain', '$host', '$pathname', '$raw_user_agent']);

export interface CaptureLike {
  uuid?: string;
  event: string;
  properties: Record<string, unknown>;
  timestamp?: Date;
  [k: string]: unknown;
}

const MAX_DEPTH = 6;

const isPlainObject = (v: unknown): v is Record<string, unknown> => {
  if (!v || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/** Plain data only, every string scrubbed. Anything else (File, handle, Date, Error, node…) becomes undefined. */
export function clean(v: unknown, urlLike = false, depth = 0): unknown {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') return urlLike ? scrubNamesOnly(v) : scrub(v);
  if (depth >= MAX_DEPTH) return undefined;
  if (Array.isArray(v)) return v.map((x) => clean(x, urlLike, depth + 1)).filter((x) => x !== undefined);
  if (isPlainObject(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const c = clean(x, urlLike, depth + 1);
      if (c !== undefined) out[scrub(k)] = c;
    }
    return out;
  }
  return undefined;
}

const FRAME_KEYS = ['platform', 'filename', 'function', 'lineno', 'colno', 'in_app', 'chunk_id', 'resolved', 'lang'] as const;

/** A stack frame: the app's own script URLs stay as they are (source maps need them), the rest is scrubbed. */
function cleanFrame(f: Record<string, unknown>, origin: string | undefined) {
  const out: Record<string, unknown> = {};
  for (const k of FRAME_KEYS) {
    const v = f[k];
    if (v === undefined) continue;
    if (k === 'filename' && typeof v === 'string') out[k] = origin && v.startsWith(`${origin}/`) ? scrubNamesOnly(v) : scrub(v);
    else {
      const c = clean(v);
      if (c !== undefined) out[k] = c;
    }
  }
  return out;
}

function cleanExceptionList(list: unknown, origin: string | undefined) {
  if (!Array.isArray(list)) return undefined;
  return list.filter(isPlainObject).map((ex) => {
    const out: Record<string, unknown> = {};
    if (typeof ex.type === 'string') out.type = scrub(ex.type);
    if (typeof ex.value === 'string') out.value = scrub(ex.value);
    if (isPlainObject(ex.mechanism)) {
      const { type, handled, synthetic } = ex.mechanism;
      out.mechanism = clean({ type, handled, synthetic });
    }
    if (isPlainObject(ex.stacktrace)) {
      const frames = Array.isArray(ex.stacktrace.frames) ? ex.stacktrace.frames.filter(isPlainObject).map((f) => cleanFrame(f, origin)) : [];
      out.stacktrace = { type: typeof ex.stacktrace.type === 'string' ? ex.stacktrace.type : 'raw', frames };
    }
    return out;
  });
}

/** The allowlisted, scrubbed copy of an event, or null when the event isn't in the catalogue. */
export function sanitizeEvent<T extends CaptureLike>(cr: T, origin?: string): T | null {
  if (!ALLOWED_EVENTS.has(cr.event)) return null;
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cr.properties ?? {})) {
    if (!ALLOWED_PROPS.has(k)) continue;
    const c = k === '$exception_list' ? cleanExceptionList(v, origin) : clean(v, URL_PROPS.has(k));
    if (c !== undefined) props[k] = c;
  }
  const out = { ...cr, properties: props };
  delete out.$set;
  delete out.$set_once;
  delete out.$unset;
  return out;
}
