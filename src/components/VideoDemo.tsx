import { useEffect } from 'react';
import { useLoop, type LoopStep } from '../lib/useLoop';
import { PauseIcon, PlayIcon, SoundIcon } from './VideoPlayer';

/*
 * A video with the app's real control bar, for the Shortcuts and What's new panes. Every key
 * press flashes a big icon over the video showing what it did, with the key under it.
 */

type Flash = 'pause' | 'play' | 'mute' | 'sound' | 'forward' | 'back';
interface V {
  t: number;
  playing: boolean;
  muted: boolean;
  flash: { icon: Flash; key: string; note?: string; id: number } | null;
}

const LENGTH_S = 48;
const START: V = { t: 12, playing: true, muted: false, flash: null };

const press = (at: number, key: string, icon: Flash, patch: (s: V) => Partial<V>, note?: string): LoopStep<V> => [at, (s) => ({ ...patch(s), flash: { icon, key, note, id: at } })];
const P_PAUSE = (at: number) => press(at, 'P', 'pause', () => ({ playing: false }));
const P_PLAY = (at: number) => press(at, 'P', 'play', () => ({ playing: true }));
const FWD = (at: number) => press(at, '→', 'forward', (s) => ({ t: Math.min(LENGTH_S, s.t + 5) }), '+5 s');
const BACK = (at: number) => press(at, '←', 'back', (s) => ({ t: Math.max(0, s.t - 5) }), '−5 s');
const MUTE = (at: number) => press(at, 'M', 'mute', () => ({ muted: true }));
const SOUND = (at: number) => press(at, 'M', 'sound', () => ({ muted: false }));

const SCRIPTS = {
  all: { steps: [P_PAUSE(1600), P_PLAY(3400), FWD(5000), MUTE(6800), SOUND(8400)], length: 10000 },
  play: { steps: [P_PAUSE(1200), P_PLAY(3200)], length: 4800 },
  seek: { steps: [FWD(1200), FWD(2600), BACK(4200)], length: 5800 },
  mute: { steps: [MUTE(1200), SOUND(3200)], length: 4800 },
};

export function VideoDemo({ script = 'all' }: { script?: keyof typeof SCRIPTS }) {
  const { steps, length } = SCRIPTS[script];
  const [s, set] = useLoop(START, steps, length);
  // While playing, the clock runs, so a pause visibly stops it.
  useEffect(() => {
    if (!s.playing) return;
    const id = window.setInterval(() => set((v) => ({ ...v, t: Math.min(LENGTH_S, v.t + 1) })), 1000);
    return () => clearInterval(id);
  }, [s.playing, set]);
  const f = s.t / LENGTH_S;
  return (
    <div className="wn-scene scene-video" inert>
      <div className="scene-clip demo-frame" style={{ ['--pos' as string]: `${30 + f * 40}% 62%` }}>
        <div className="video-player">
          {s.flash && (
            <span className="scene-flash" key={s.flash.id}>
              <span className="scene-flash-icon">
                <FlashIcon icon={s.flash.icon} />
              </span>
              <span className="scene-flash-key">
                <kbd>{s.flash.key}</kbd>
                {s.flash.note}
              </span>
            </span>
          )}
          <div className="vbar">
            <span className="vbar-btn">{s.playing ? <PauseIcon /> : <PlayIcon />}</span>
            <span className="vbar-time">{clock(s.t)}</span>
            <span className="vbar-track">
              <span className="vbar-fill" style={{ width: `${f * 100}%` }} />
              <span className="vbar-knob" style={{ left: `${f * 100}%` }} />
            </span>
            <span className="vbar-time">{clock(LENGTH_S)}</span>
            <span className="vbar-btn">
              <SoundIcon muted={s.muted} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function FlashIcon({ icon }: { icon: Flash }) {
  switch (icon) {
    case 'pause':
      return <PauseIcon />;
    case 'play':
      return <PlayIcon />;
    case 'mute':
      return <SoundIcon muted />;
    case 'sound':
      return <SoundIcon muted={false} />;
    case 'forward':
    case 'back':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={icon === 'back' ? { scale: '-1 1' } : undefined}>
          <path d="M5 6l6 6-6 6M12 6l6 6-6 6" />
        </svg>
      );
  }
}

const clock = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
