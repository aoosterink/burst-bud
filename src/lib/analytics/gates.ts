/**
 * Whether this Visit sends anything. Nothing is sent (failures included) when:
 *  - there's no PostHog key in this build;
 *  - the "Share anonymous stats" switch is off;
 *  - the browser sends Global Privacy Control or Do Not Track;
 *  - it's localhost or a Vercel preview, unless the dev override is on (the dev options switch
 *    or `?analytics=on`); then events are tagged `environment: dev`.
 */

export type Environment = 'prod' | 'dev';

export interface GateInput {
  key: string | undefined;
  shareStats: boolean;
  privacySignal: boolean;
  /** VERCEL_ENV at build time: 'production', 'preview', 'development' or '' (local build). */
  vercelEnv: string;
  hostname: string;
  override: boolean;
}

export type Gate = { send: true; environment: Environment } | { send: false; reason: 'no-key' | 'switch-off' | 'privacy-signal' | 'environment' };

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$|\.local$/;

export function computeGate(g: GateInput): Gate {
  if (!g.key) return { send: false, reason: 'no-key' };
  if (!g.shareStats) return { send: false, reason: 'switch-off' };
  if (g.privacySignal) return { send: false, reason: 'privacy-signal' };
  const prod = g.vercelEnv === 'production' && !LOCAL.test(g.hostname);
  if (prod) return { send: true, environment: 'prod' };
  return g.override ? { send: true, environment: 'dev' } : { send: false, reason: 'environment' };
}

/** Global Privacy Control or Do Not Track. */
export function browserPrivacySignal(): boolean {
  if (typeof navigator === 'undefined') return false;
  const n = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  const w = window as Window & { doNotTrack?: string };
  const dnt = n.doNotTrack ?? w.doNotTrack ?? n.msDoNotTrack;
  return n.globalPrivacyControl === true || dnt === '1' || dnt === 'yes';
}

export const DEV_OVERRIDE_KEY = 'burst:dev-analytics';

/** `?analytics=on` for this page load, or the dev options switch. */
export function devOverride(): boolean {
  try {
    if (new URLSearchParams(location.search).get('analytics') === 'on') return true;
    return localStorage.getItem(DEV_OVERRIDE_KEY) === '1';
  } catch {
    return false;
  }
}
