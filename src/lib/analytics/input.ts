/**
 * Which input did an Action: the most recent pointer press or key press, picked up by listeners on
 * the window, so call sites only name the Action and the Place. Keys typed into a text field are
 * never recorded (only Enter, Escape, Tab and the arrows there).
 */

export type Input = string;

let last: { input: Input; at: number } | null = null;
let installed = false;

const POINTER: Record<string, Input> = { mouse: 'click', touch: 'tap', pen: 'pen' };

const isEditable = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input:not([type=checkbox]):not([type=radio]), textarea, [contenteditable=""], [contenteditable=true]');
const FIELD_KEYS = new Set(['Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** `key:K`, `key:Space`, `key:⇧ArrowRight`, `key:⌘Z`, `key:⌥R`. Letters by their position, since ⌥R types "®" on a Mac. */
export function keyLabel(e: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>): Input {
  let k = e.key;
  const letter = /^Key([A-Z])$/.exec(e.code ?? '');
  if (k === ' ') k = 'Space';
  else if (letter) k = letter[1];
  else if (k.length === 1) k = k.toUpperCase();
  // Shift is part of a symbol ("?") but not of a letter or a named key.
  const shift = e.shiftKey && (letter || k.length > 1) ? '⇧' : '';
  return `key:${e.ctrlKey ? '⌃' : ''}${e.altKey ? '⌥' : ''}${shift}${e.metaKey ? '⌘' : ''}${k}`;
}

export function installInputTracker() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const opts = { capture: true, passive: true };
  window.addEventListener('pointerdown', (e) => (last = { input: POINTER[e.pointerType] ?? 'click', at: performance.now() }), opts);
  window.addEventListener(
    'keydown',
    (e) => {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      if (isEditable(e.target) && !FIELD_KEYS.has(e.key)) return;
      last = { input: keyLabel(e), at: performance.now() };
    },
    opts,
  );
}

/** The input behind what's happening now; `fallback` when nothing happened in the last moment. */
export function currentInput(fallback: Input = 'click'): Input {
  return last && performance.now() - last.at < 2000 ? last.input : fallback;
}
