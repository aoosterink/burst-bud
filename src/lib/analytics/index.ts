import posthog, { type CaptureResult } from 'posthog-js';
// Web Vitals from the bundle, so PostHog never loads a script of its own.
import 'posthog-js/dist/web-vitals';
import { releasesSince } from '../../changelog';
import { getSettings, subscribeSettings } from '../settings';
import { isTimeout } from '../timeout';
import { browserPrivacySignal, computeGate, devOverride, type Environment, type Gate } from './gates';
import { currentInput, installInputTracker, type Input } from './input';
import { daysBucket, localDate, round2, type DaysBucket } from './round';
import { sanitizeEvent } from './sanitize';
import { ActionSummary, type SeekMethod, type VisitEnd } from './summary';

/**
 * Anonymous usage stats and failure reports, behind one small API:
 *  - track(): a live event (Funnel, Shoot profile, Timings);
 *  - act() / seek() / preview(): counted into the batched Action summary;
 *  - report(): a handled failure or a hang, with a static message and a fingerprint.
 * Nothing is sent unless the gates in gates.ts allow it; everything that is sent goes through the
 * allowlist and scrub() in sanitize.ts. No cookies, no IDs: PostHog runs cookieless, in memory.
 */

export { rememberNames } from './scrub';
export { extOf, cameraName, type ScanStats } from './profile';
export type { SeekMethod } from './summary';

export type Place =
  | 'import' | 'stage' | 'strip' | 'navigator' | 'overview' | 'topbar' | 'focusbar' | 'toast'
  | 'settings' | 'shortcuts' | 'whatsnew' | 'save-dialog' | 'confirm-dialog' | 'auto';
export type Phase = 'boot' | 'import' | 'resume' | 'review' | 'save';

const KEY = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) || '/a';
export const LAST_VISIT_KEY = 'burst:last-visit';

const visitId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random()).slice(2);
const summary = new ActionSummary();
const MAX_FAILURES = 10;
const SUMMARY_EVERY_MS = 120_000;

let gate: Gate = { send: false, reason: 'no-key' };
let started = false;
let initialized = false;
let phase: Phase = 'boot';
let shootState: 'new' | 'resumed' | undefined;
let firstReviewSent = false;
let firstKeepSent = false;
let firstPhotoFrom: number | null = null;
/** How the Visit is ending, as far as we know: the last exit decision, and kept photos not saved since. */
let lastExit: VisitEnd | undefined;
let unsavedKeeps = false;
const failures = new Set<string>();

const sendable = () => gate.send && initialized;
const secondsIn = () => performance.now() / 1000;
const now = () => performance.now();

/** 'prod' / 'dev' while this Visit sends, null otherwise. */
export const analyticsEnvironment = (): Environment | null => (gate.send ? gate.environment : null);

function readStorage(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}

function common(): Record<string, unknown> {
  return {
    visit_id: visitId,
    release: __RELEASE__,
    app_version: __APP_VERSION__,
    environment: gate.send ? gate.environment : 'dev',
    internal: readStorage('burst:dev') === '1',
    ...(shootState ? { shoot_state: shootState } : {}),
  };
}

/** One per fingerprint per Visit and at most 10 per Visit; the rest is counted in the Action summary. */
function admitFailure(props: Record<string, unknown>): boolean {
  const list = props.$exception_list as Array<{ type?: string; value?: string }> | undefined;
  const fp = typeof props.$exception_fingerprint === 'string' ? props.$exception_fingerprint : `crash:${list?.[0]?.type ?? 'Error'}:${(list?.[0]?.value ?? '').slice(0, 80)}`;
  if (failures.has(fp) || failures.size >= MAX_FAILURES) {
    summary.droppedFailure();
    return false;
  }
  failures.add(fp);
  props.$exception_fingerprint = fp;
  props.failure_kind ??= 'crash';
  props.phase ??= phase;
  return true;
}

/** PostHog's before_send: the gates, the common properties, the failure limits, then the allowlist. */
export function beforeSend(cr: CaptureResult | null): CaptureResult | null {
  if (!cr || !gate.send) return null;
  const out = sanitizeEvent({ ...cr, properties: { ...cr.properties, ...common() } }, typeof location !== 'undefined' ? location.origin : undefined);
  if (!out) return null;
  if (out.event === '$exception' && !admitFailure(out.properties)) return null;
  return out;
}

function initPostHog(environment: Environment) {
  if (initialized || !KEY) return;
  initialized = true;
  posthog.init(KEY, {
    api_host: HOST,
    ui_host: 'https://eu.posthog.com',
    // No cookies, no storage, no IDs: PostHog derives a daily hash on its servers.
    cookieless_mode: 'always',
    persistence: 'memory',
    disable_persistence: true,
    person_profiles: 'never',
    // Only explicit code sends events: file names live in the DOM and its attributes.
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    rageclick: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    disable_scroll_properties: true,
    capture_exceptions: false,
    logs: { captureConsoleLogs: false },
    // Never: replays, screenshots, surveys, tours, feature flags, remote config, scripts from PostHog.
    disable_session_recording: true,
    enable_recording_console_log: false,
    disable_surveys: true,
    disable_product_tours: true,
    disable_web_experiments: true,
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    save_referrer: false,
    save_campaign_params: false,
    mask_personal_data_properties: true,
    capture_performance: { web_vitals: true, network_timing: false, web_vitals_allowed_metrics: ['LCP', 'INP', 'CLS'], web_vitals_attribution: false },
    debug: environment === 'dev',
    before_send: beforeSend,
  });
}

/** Writes today's date to burst:last-visit and returns how long ago the previous one was; deletes it when not sending. */
function lastVisit(sending: boolean): DaysBucket | undefined {
  try {
    if (!sending) {
      localStorage.removeItem(LAST_VISIT_KEY);
      return undefined;
    }
    const today = localDate(new Date());
    const bucket = daysBucket(localStorage.getItem(LAST_VISIT_KEY), today);
    localStorage.setItem(LAST_VISIT_KEY, today);
    return bucket;
  } catch {
    return undefined;
  }
}

function computeNow(): Gate {
  return computeGate({
    key: KEY,
    shareStats: getSettings().shareStats,
    privacySignal: browserPrivacySignal(),
    vercelEnv: __VERCEL_ENV__,
    hostname: typeof location !== 'undefined' ? location.hostname : '',
    override: devOverride(),
  });
}

function settingsSnapshot() {
  const s = getSettings();
  const theme = readStorage('burst:theme');
  let seen = readStorage('burst:seen-version');
  if (!seen) {
    let usedBefore = false;
    try {
      usedBefore = Object.keys(localStorage).some((k) => k.startsWith('burst:') && k !== LAST_VISIT_KEY && k !== 'burst:settings');
    } catch {
      /* storage blocked */
    }
    seen = usedBefore ? '0.3.0' : __APP_VERSION__;
  }
  const n = navigator as Navigator & { deviceMemory?: number };
  return {
    theme: theme === 'light' || theme === 'dark' ? theme : 'system',
    autoplay: s.autoplay,
    sound: s.sound,
    rotate_one: s.rotateOne,
    focus_mode: readStorage('burst:focus') === '1',
    last_view: readStorage('burst:view') === 'overview' ? 'overview' : 'timeline',
    versions_behind: releasesSince(seen).length,
    fs_access: 'showDirectoryPicker' in window,
    opfs: typeof navigator.storage?.getDirectory === 'function',
    fullscreen: !!document.fullscreenEnabled,
    pointer: matchMedia('(pointer: coarse)').matches ? 'coarse' : 'fine',
    dpr: round2(devicePixelRatio || 1),
    cpu_cores: round2(navigator.hardwareConcurrency || 0),
    device_memory_gb: n.deviceMemory ? round2(n.deviceMemory) : null,
  };
}

/** Start: check the gates, start PostHog when they allow it, send page_loaded. Call once, before rendering. */
export function initAnalytics() {
  if (started || typeof window === 'undefined') return;
  started = true;
  installInputTracker();
  gate = computeNow();
  const days = lastVisit(gate.send);
  if (gate.send) {
    initPostHog(gate.environment);
    track('page_loaded', { days_since_last_visit: days ?? 'first', ...settingsSnapshot() });
  }
  // The switch can change mid-Visit: off stops everything at once, on starts from here.
  subscribeSettings(() => {
    const was = gate.send;
    const next = computeNow();
    gate = next;
    if (next.send && !was) {
      lastVisit(true);
      initPostHog(next.environment);
    } else if (!next.send && was) lastVisit(false);
  });
  installCrashListeners();
  setInterval(() => flushSummary(), SUMMARY_EVERY_MS);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushSummary(true));
  window.addEventListener('pagehide', () => {
    flushImportTiming();
    flushSummary(true, lastExit ?? (unsavedKeeps ? 'closed-unsaved' : 'closed'));
  });
}

// ---------------------------------------------------------------------------
// Live events

export function track(event: string, props: Record<string, unknown> = {}, beacon = false) {
  if (!sendable()) return;
  posthog.capture(event, props, beacon ? { transport: 'sendBeacon', send_instantly: true } : undefined);
}

function flushSummary(beacon = false, visitEnd?: VisitEnd) {
  const s = summary.take(visitEnd);
  if (s) track('action_summary', s, beacon);
}

export const setPhase = (p: Phase) => void (phase = p);

/** Funnel: the person picked a route into a Shoot. */
export function shootOpening(route: 'picker' | 'upload' | 'drop' | 'resume' | 'auto-resume', extra: { drop_kind?: 'handle' | 'entries' | 'loose'; picker_blocked?: boolean } = {}) {
  setPhase(route === 'resume' || route === 'auto-resume' ? 'resume' : 'import');
  track('shoot_opening', { route, ...extra });
}

export function shootOpened(state: 'new' | 'resumed', gapMs: number) {
  shootState = state;
  setPhase('review');
  firstPhotoFrom = now();
  track('shoot_opened', { shoot_state: state, gap_ms: round2(gapMs) });
}

export function shootClosed() {
  shootState = undefined;
  firstPhotoFrom = null;
  setPhase('import');
}

/** The first photo (or video) of a just-opened Shoot is on screen. */
export function firstPhotoShown() {
  if (firstPhotoFrom === null) return;
  track('timing_first_photo', { ms: round2(now() - firstPhotoFrom) });
  firstPhotoFrom = null;
}

// Import timing: sent once the local copy is done on the routes that make one.
let pendingImport: Record<string, unknown> | null = null;
export function importTiming(t: { route: string; scanMs: number; filesTotal: number; sizeTotal: number; awaitCopy: boolean }) {
  flushImportTiming();
  const props = { route: t.route, scan_ms: round2(t.scanMs), files_total: round2(t.filesTotal), size_total: round2(t.sizeTotal) };
  if (t.awaitCopy) pendingImport = props;
  else track('timing_import', props);
}
export function localCopyDone(ms: number) {
  if (!pendingImport) return;
  track('timing_import', { ...pendingImport, local_copy_ms: round2(ms) });
  pendingImport = null;
}
function flushImportTiming() {
  if (pendingImport) track('timing_import', pendingImport, true);
  pendingImport = null;
}

export function saveFinished(p: { mode: 'folder' | 'zip'; outcome: 'completed' | 'stopped' | 'refused' | 'failed'; copied: number; skipped: number; failed: number; ms: number; files: number; bytes: number }) {
  if (p.outcome === 'completed' && p.copied > 0) unsavedKeeps = false;
  track('save_finished', { mode: p.mode, outcome: p.outcome, copied: round2(p.copied), skipped: round2(p.skipped), failed: round2(p.failed) });
  track('timing_save', { mode: p.mode, ms: round2(p.ms), files: round2(p.files), bytes: round2(p.bytes), outcome: p.outcome });
  flushSummary();
}

// ---------------------------------------------------------------------------
// Actions

const LABEL_ACTIONS = new Set(['keep', 'unkeep', 'archive_rest', 'restore_burst', 'restore_mini', 'archive_group', 'unarchive_group', 'archive_all_confirmed']);

/**
 * Count an Action. The input is the pointer or key behind it, unless given (hold, drag, wheel,
 * pinch, dblclick, drop…). Never call it for developer-only actions.
 */
export function act(action: string, place: Place, input?: Input, extra?: { from_ms?: number; to_ms?: number }) {
  if (!sendable()) return;
  const how = input ?? currentInput();
  summary.act(action, place, how, secondsIn(), extra);
  if (action === 'exit_confirmed') lastExit = 'exit-confirmed';
  else if (action === 'exit_stayed') lastExit = 'exit-stayed';
  else if (action !== 'exit_open') lastExit = undefined;
  if (action === 'keep') {
    unsavedKeeps = true;
    if (!firstKeepSent) {
      firstKeepSent = true;
      track('first_keep', { place, input: how });
    }
  }
  if (LABEL_ACTIONS.has(action)) firstReview(action);
}

/** An Action made of many small events (wheel, pinch): counted once per run, a run ends after 300 ms of rest. */
export function actRun(action: string, place: Place, input: Input) {
  if (!sendable()) return;
  if (summary.startsRun(`act:${action}`, now())) act(action, place, input);
}

function firstReview(method: string) {
  if (firstReviewSent || !shootState) return;
  firstReviewSent = true;
  track('first_review', { method });
}

/**
 * Frames moved by a seek method. Pass the same object for every move of one press (`token`), or
 * 'run' for wheel-like input; without it every call is its own gesture.
 */
export function seek(method: SeekMethod, frames = 1, token?: object | 'run') {
  if (!sendable() || !frames) return;
  summary.seek(method, frames, now(), token);
  firstReview(method);
}

/** A What's new item or a shortcut was looked at (hover, focus or click). */
export function preview(id: string) {
  if (sendable()) summary.preview(id);
}

/** A file that wouldn't decode while reviewing: a skipped file, not a Failure. */
export function decodeFailed(ext: string) {
  if (sendable()) summary.skippedFile(ext, 'decode-failed');
}

// ---------------------------------------------------------------------------
// Failures

const SAFE_NAME = /^[A-Za-z][A-Za-z0-9]{0,40}$/;
const FRAME_LINE = /^\s*at\s|@.*:\d+:\d+\)?\s*$/;

/** A copy of an error with a static message: the original's message can hold names, its stack frames stay. */
export function safeError(err: unknown, message: string): Error {
  const e = new Error(message);
  const name = err instanceof Error || (err && typeof err === 'object' && 'name' in err) ? String((err as Error).name) : '';
  if (SAFE_NAME.test(name)) e.name = name;
  const stack = err instanceof Error ? err.stack : undefined;
  if (stack) {
    const frames = stack.split('\n').filter((l) => FRAME_LINE.test(l));
    if (frames.length) e.stack = `${e.name}: ${message}\n${frames.join('\n')}`;
  }
  return e;
}

/**
 * Report a handled failure (or a hang, when it's a timeout). `message` is a static description, never
 * built from names; `fingerprint` groups it (one report per fingerprint per Visit).
 */
export function report(err: unknown, o: { message: string; fingerprint: string; phase?: Phase; kind?: 'handled' | 'hang' }) {
  if (!sendable()) return;
  const kind = o.kind ?? (isTimeout(err) ? 'hang' : 'handled');
  posthog.captureException(safeError(err, o.message), { failure_kind: kind, phase: o.phase ?? phase, $exception_fingerprint: `${kind}:${o.fingerprint}` });
}

/** React's root error callbacks and the error boundary: a crash. */
export function reportCrash(err: unknown) {
  if (!sendable()) return;
  posthog.captureException(err, { failure_kind: 'crash', phase });
}

function installCrashListeners() {
  const ours = (e: unknown) => {
    const stack = e instanceof Error ? e.stack ?? '' : '';
    // Errors from browser extensions and injected scripts aren't ours.
    return !stack || stack.includes(location.origin);
  };
  window.addEventListener('error', (ev) => {
    const e = ev.error;
    if (!(e instanceof Error) || /ResizeObserver loop/.test(e.message) || !ours(e)) return;
    reportCrash(e);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const e = ev.reason;
    if (e instanceof Error && ours(e)) reportCrash(e);
  });
}
