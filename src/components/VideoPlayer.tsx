import { useLayoutEffect, useRef, useState } from 'react';
import type { MediaItem } from '../lib/types';
import { act, firstPhotoShown } from '../lib/analytics';
import { setAspect } from '../lib/images';
import { useElementSize, useRotation } from '../lib/hooks';
import type { Rotation } from '../lib/rotate';
import { getSettings, useSettings } from '../lib/settings';
import { prefersMuted, rememberPosition, setActiveVideo, setMutedPref, toggleVideo, videoFor } from '../lib/video';

/**
 * The focused video: starts playing as soon as it's on screen, with our own controls (the
 * browser's controls take keyboard focus, after which the app's keys stop working).
 * Click the video to play / pause; ← → seek, P plays / pauses, M mutes (see ReviewScreen).
 */
export function VideoPlayer({ item, onAspect }: { item: MediaItem; onAspect: (a: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const rot = useRotation(item.id);
  const { autoplay } = useSettings();
  const [el, setEl] = useState<HTMLVideoElement | null>(null);
  /** A turn the file can't carry (WebM, MKV, …): turned on screen instead. */
  const [cssRotation, setCssRotation] = useState<Rotation>(0);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [muted, setMuted] = useState(prefersMuted);
  /** The browser refused to start with sound, so it started muted. */
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useLayoutEffect(() => {
    const entry = videoFor(item);
    const v = entry.el;
    host.current!.appendChild(v);
    setEl(v);
    setActiveVideo(v);
    setCssRotation(entry.cssRotation);

    const sync = () => {
      setPlaying(!v.paused && !v.ended);
      setEnded(v.ended);
      setMuted(v.muted);
      if (!v.muted) setSoundBlocked(false);
      setTime(v.currentTime);
      setDuration(Number.isFinite(v.duration) ? v.duration : 0);
    };
    const meta = () => {
      if (v.videoWidth && v.videoHeight) {
        const a = v.videoWidth / v.videoHeight;
        const shown = entry.cssRotation % 180 ? 1 / a : a;
        setAspect(item.id, shown);
        onAspect(shown);
        firstPhotoShown();
      }
      sync();
    };
    const events = ['play', 'pause', 'ended', 'seeked', 'timeupdate', 'durationchange', 'volumechange'] as const;
    for (const ev of events) v.addEventListener(ev, sync);
    v.addEventListener('loadedmetadata', meta);
    if (v.readyState >= 1) meta();
    else sync();

    // Smooth progress while playing (timeupdate only fires a few times a second).
    let raf = 0;
    const tick = () => {
      setTime(v.currentTime);
      raf = requestAnimationFrame(tick);
    };
    const startTick = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    };
    const stopTick = () => cancelAnimationFrame(raf);
    v.addEventListener('playing', startTick);
    v.addEventListener('pause', stopTick);

    // Instant play (unless turned off in settings), with sound unless the browser refuses;
    // then muted with a hint.
    if (v.ended) v.currentTime = 0;
    v.muted = prefersMuted();
    let alive = true;
    entry.ready.then(() => {
      if (!alive) return;
      setCssRotation(entry.cssRotation);
      if (!getSettings().autoplay) return;
      v.play().catch((err: DOMException) => {
        if (!alive || err?.name !== 'NotAllowedError' || v.muted) return;
        v.muted = true;
        v.play()
          .then(() => alive && setSoundBlocked(true))
          .catch(() => {});
      });
    });

    return () => {
      alive = false;
      stopTick();
      for (const ev of events) v.removeEventListener(ev, sync);
      v.removeEventListener('loadedmetadata', meta);
      v.removeEventListener('playing', startTick);
      v.removeEventListener('pause', stopTick);
      rememberPosition(item.id, v);
      v.pause();
      v.remove();
      setActiveVideo(null);
    };
    // rot: a turned video is another element (see video.ts).
  }, [item, rot, onAspect]);

  // Turned with CSS: the element takes the frame's size with width and height swapped.
  const size = useElementSize(host);
  useLayoutEffect(() => {
    if (!el) return;
    const sw = cssRotation % 180 !== 0;
    Object.assign(el.style, cssRotation
      ? { position: 'absolute', left: '50%', top: '50%', width: `${sw ? size.height : size.width}px`, height: `${sw ? size.width : size.height}px`, transform: `translate(-50%, -50%) rotate(${cssRotation}deg)` }
      : { position: '', left: '', top: '', width: '', height: '', transform: '' });
  }, [el, cssRotation, size.width, size.height]);

  const toggleMute = (pill = false) => {
    if (!el) return;
    act(pill ? 'video_unmute_pill' : el.muted ? 'video_unmute' : 'video_mute', 'stage');
    el.muted = !el.muted;
    setMutedPref(el.muted);
  };
  const playPause = () => {
    const replay = ended;
    const did = toggleVideo();
    if (did) act(replay ? 'video_replay' : `video_${did}`, 'stage');
  };

  // Scrubbing ----------------------------------------------------------------
  const track = useRef<HTMLDivElement>(null);
  const scrub = useRef<{ wasPlaying: boolean } | null>(null);
  const seekAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    if (!el || !duration) return;
    el.currentTime = Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * duration;
    setTime(el.currentTime);
  };

  const fraction = duration ? Math.min(1, time / duration) : 0;
  const noFocus = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className={`video-player${playing ? ' playing' : ''}`}>
      <div className="video-host" ref={host} onClick={playPause} />
      {/* Autoplay is off and it hasn't started yet: a big play button. */}
      {el && !autoplay && !playing && !ended && time === 0 && (
        <button className="video-replay" onMouseDown={noFocus} onClick={playPause} aria-label="Play (P)">
          <PlayIcon large />
        </button>
      )}
      {ended && (
        <button className="video-replay" onMouseDown={noFocus} onClick={playPause} aria-label="Play again">
          <ReplayIcon />
        </button>
      )}
      {soundBlocked && muted && (
        <button className="pill video-unmute" onMouseDown={noFocus} onClick={() => toggleMute(true)}>
          <SoundIcon muted /> Tap to unmute
        </button>
      )}
      <div className="vbar" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        <button className="vbar-btn" onMouseDown={noFocus} onClick={playPause} aria-label={playing ? 'Pause (P)' : ended ? 'Play again (P)' : 'Play (P)'} title={playing ? 'Pause (P)' : 'Play (P)'}>
          {playing ? <PauseIcon /> : ended ? <ReplayIcon small /> : <PlayIcon />}
        </button>
        <span className="vbar-time">{clock(time)}</span>
        <div
          className="vbar-track"
          ref={track}
          role="slider"
          aria-label="Position in video"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(time)}
          aria-valuetext={`${clock(time)} of ${clock(duration)}`}
          onPointerDown={(e) => {
            if (e.button !== 0 || !el) return;
            act('video_seek_drag', 'stage', 'drag');
            e.currentTarget.setPointerCapture(e.pointerId);
            scrub.current = { wasPlaying: !el.paused };
            el.pause();
            seekAt(e.clientX);
          }}
          onPointerMove={(e) => scrub.current && seekAt(e.clientX)}
          onPointerUp={() => {
            if (scrub.current?.wasPlaying && el && !el.ended) el.play().catch(() => {});
            scrub.current = null;
          }}
          onPointerCancel={() => (scrub.current = null)}
        >
          <span className="vbar-fill" style={{ width: `${fraction * 100}%` }} />
          <span className="vbar-knob" style={{ left: `${fraction * 100}%` }} />
        </div>
        <span className="vbar-time">{clock(duration)}</span>
        <button className="vbar-btn" onMouseDown={noFocus} onClick={() => toggleMute()} aria-label={muted ? 'Unmute (M)' : 'Mute (M)'} title={muted ? 'Unmute (M)' : 'Mute (M)'}>
          <SoundIcon muted={muted} />
        </button>
      </div>
    </div>
  );
}

const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

export function PlayIcon({ large = false }: { large?: boolean }) {
  const s = large ? 26 : 14;
  return (
    <svg width={s} height={s} viewBox="0 0 16 16" aria-hidden="true" fill="currentColor" style={large ? { marginLeft: 3 } : undefined}>
      <path d="M4 2.5v11a.6.6 0 0 0 .9.5l9-5.5a.6.6 0 0 0 0-1l-9-5.5a.6.6 0 0 0-.9.5z" />
    </svg>
  );
}
export function PauseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <rect x="3" y="2.5" width="3.5" height="11" rx="0.8" />
      <rect x="9.5" y="2.5" width="3.5" height="11" rx="0.8" />
    </svg>
  );
}
function ReplayIcon({ small = false }: { small?: boolean }) {
  const s = small ? 14 : 26;
  return (
    <svg width={s} height={s} viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 8a5.5 5.5 0 1 0 1.7-4" />
      <path d="M2.5 2.5v3h3" />
    </svg>
  );
}
export function SoundIcon({ muted }: { muted: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 6h2.5l3.5-3v10l-3.5-3H2.5z" fill="currentColor" />
      {muted ? <path d="M11 6l3.5 4M14.5 6 11 10" /> : <path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.6a6 6 0 0 1 0 8.8" />}
    </svg>
  );
}
