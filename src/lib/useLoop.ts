import { useEffect, useState } from 'react';

/** At `at` ms, merge a patch (or what a function of the current state returns) into the state. */
export type LoopStep<T> = [at: number, patch: Partial<T> | ((s: T) => Partial<T>)];

/** Plays steps on a state from `start`, looping every `length` ms. The script is fixed per mount.
 *  Also returns the setter, for state that moves on its own (a clock). */
export function useLoop<T>(start: T, steps: LoopStep<T>[], length: number) {
  const [state, setState] = useState(start);
  useEffect(() => {
    let timers: number[] = [];
    const run = () => {
      setState(start);
      timers = steps.map(([at, patch]) => window.setTimeout(() => setState((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })), at));
      timers.push(window.setTimeout(run, length));
    };
    run();
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [state, setState] as const;
}
