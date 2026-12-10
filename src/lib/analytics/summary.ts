import { round2 } from './round';

/**
 * The Action summary: every Action as `action·place·input` → { count, first_at_s } since the last
 * summary, plus seek gestures and frames per method, previews, and (last summary only) how the Visit
 * ended. Sent in batches instead of one event per Action.
 */

export type SeekMethod = 'hold-slide' | 'wheel' | 'strip' | 'sliver' | 'keys' | 'navigator-drag' | 'navigator-click' | 'navigator-wheel';
export type VisitEnd = 'exit-confirmed' | 'exit-stayed' | 'closed-unsaved' | 'closed';

interface ActionRecord {
  count: number;
  first_at_s: number;
  from_ms?: number;
  to_ms?: number;
}

/** A wheel run (or any run of small events) is one gesture until it rests this long. */
export const RUN_REST_MS = 300;

export const actionKey = (action: string, place: string, input: string) => `${action}·${place}·${input}`;

export class ActionSummary {
  private actions = new Map<string, ActionRecord>();
  private seeks = new Map<SeekMethod, { gestures: number; frames: number }>();
  private previews = new Map<string, number>();
  private skipped = new Map<string, number>();
  private skippedReasons = new Map<string, number>();
  private dropped = 0;
  /** When each combination was first used this Visit (survives the per-summary reset). */
  private firstSeen = new Map<string, number>();
  private lastRun = new Map<string, number>();
  private lastToken = new Map<SeekMethod, object>();

  /** `now` is seconds into the Visit. */
  act(action: string, place: string, input: string, now: number, extra?: { from_ms?: number; to_ms?: number }) {
    const key = actionKey(action, place, input);
    if (!this.firstSeen.has(key)) this.firstSeen.set(key, Math.round(now));
    const rec = this.actions.get(key) ?? { count: 0, first_at_s: this.firstSeen.get(key)! };
    rec.count++;
    if (extra?.from_ms !== undefined) rec.from_ms = round2(extra.from_ms);
    if (extra?.to_ms !== undefined) rec.to_ms = round2(extra.to_ms);
    this.actions.set(key, rec);
  }

  /** True when this event starts a new run of `key` (nothing for RUN_REST_MS before it). */
  startsRun(key: string, nowMs: number): boolean {
    const prev = this.lastRun.get(key);
    this.lastRun.set(key, nowMs);
    return prev === undefined || nowMs - prev > RUN_REST_MS;
  }

  /**
   * Frames moved by a seek method. A gesture is one press-slide-release (same `token` for the whole
   * press), a run of wheel events (no token: a new gesture after RUN_REST_MS of rest), or one click / key.
   */
  seek(method: SeekMethod, frames: number, nowMs: number, token?: object | 'run') {
    const s = this.seeks.get(method) ?? { gestures: 0, frames: 0 };
    let gesture: boolean;
    if (token === 'run') gesture = this.startsRun(`seek:${method}`, nowMs);
    else if (token) {
      gesture = this.lastToken.get(method) !== token;
      this.lastToken.set(method, token);
    } else gesture = true;
    if (gesture) s.gestures++;
    s.frames += Math.abs(frames);
    this.seeks.set(method, s);
    return gesture;
  }

  preview(id: string) {
    this.previews.set(id, (this.previews.get(id) ?? 0) + 1);
  }

  /** A file that turned out not to decode while reviewing (the Shoot profile was already sent). */
  skippedFile(ext: string, reason: 'decode-failed') {
    this.skipped.set(ext, (this.skipped.get(ext) ?? 0) + 1);
    this.skippedReasons.set(reason, (this.skippedReasons.get(reason) ?? 0) + 1);
  }

  /** A Failure report over the Visit's limit: counted here instead. */
  droppedFailure() {
    this.dropped++;
  }

  get empty() {
    return !this.actions.size && !this.seeks.size && !this.previews.size && !this.skipped.size && !this.dropped;
  }

  /** The summary since the last one (counts rounded), and a fresh start. */
  take(visitEnd?: VisitEnd): Record<string, unknown> | null {
    if (this.empty && !visitEnd) return null;
    const rounded = <T extends Record<string, number | undefined>>(o: T) =>
      Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k === 'first_at_s' || v === undefined ? v : round2(v)]));
    const out: Record<string, unknown> = {
      actions: Object.fromEntries([...this.actions].map(([k, v]) => [k, rounded({ ...v })])),
      seek: Object.fromEntries([...this.seeks].map(([k, v]) => [k, rounded({ ...v })])),
      previews: Object.fromEntries([...this.previews].map(([k, v]) => [k, round2(v)])),
    };
    if (this.skipped.size) {
      out.skipped_counts = Object.fromEntries([...this.skipped].map(([k, v]) => [k, round2(v)]));
      out.skipped_reasons = Object.fromEntries([...this.skippedReasons].map(([k, v]) => [k, round2(v)]));
    }
    if (this.dropped) out.failures_dropped = round2(this.dropped);
    if (visitEnd) out.visit_end = visitEnd;
    this.actions.clear();
    this.seeks.clear();
    this.previews.clear();
    this.skipped.clear();
    this.skippedReasons.clear();
    this.dropped = 0;
    return out;
  }
}
