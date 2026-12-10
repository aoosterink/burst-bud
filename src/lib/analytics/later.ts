/**
 * Failure reports from modules the analytics module itself imports (settings.ts): they can't
 * import it back without a cycle, so they report here, and the analytics module drains this
 * queue once it's set up. Nothing in here sends anything.
 */
export interface LaterReport {
  message: string;
  fingerprint: string;
}

type Sink = (err: unknown, o: LaterReport) => void;

let sink: Sink | null = null;
const queue: Array<[unknown, LaterReport]> = [];

export function reportLater(err: unknown, o: LaterReport) {
  if (sink) sink(err, o);
  else if (queue.length < 10) queue.push([err, o]);
}

export function drainReports(to: Sink) {
  sink = to;
  for (const [err, o] of queue.splice(0)) to(err, o);
}
