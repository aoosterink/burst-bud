import { useLoop } from '../lib/useLoop';
import { APP_VERSION } from '../changelog';
import { GearIcon, SettingsPanel } from './SettingsMenu';

/*
 * Changelog previews built from the app's real UI (the same components and classes), so they
 * follow the theme and never go stale like a screenshot would. They're inert: looking only.
 */

const Pointer = ({ at, down }: { at: { left: string; top: string }; down: boolean }) => (
  <span className={`mini-pointer scene-pointer${down ? ' down' : ''}`} style={at}>
    <i />
  </span>
);

// ---------------------------------------------------------------------------

const GEAR = { left: 'calc(100% - 34px)', top: '26px' };

export function SettingsScene() {
  const [s] = useLoop({ pointer: false, down: false, open: false }, [
    [400, { pointer: true }],
    [900, { down: true }],
    [1050, { open: true, down: false }],
    [1500, { pointer: false }],
  ], 7000);
  return (
    <div className="wn-scene scene-settings" inert>
      <SceneBar>
        <div className="settings">
          <button className="icon-btn" aria-pressed={s.open} tabIndex={-1}>
            <GearIcon />
          </button>
          {s.open && <SettingsPanel />}
        </div>
      </SceneBar>
      {s.pointer && <Pointer at={GEAR} down={s.down} />}
    </div>
  );
}

/** The top bar, reduced to its outline, with real controls where the scene needs them. */
function SceneBar({ children }: { children?: React.ReactNode }) {
  return (
    <div className="scene-bar">
      <b>Burst Bud</b>
      <span />
      <span />
      <span className="grow" />
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------

const VERSION_AT = { left: '44px', top: 'calc(100% - 24px)' };

export function VersionScene() {
  const [s] = useLoop({ pointer: false, down: false, open: false }, [
    [500, { pointer: true }],
    [1000, { down: true }],
    [1150, { open: true, down: false, pointer: false }],
  ], 6000);
  return (
    <div className="wn-scene scene-home" inert>
      <div className="scene-home-hero">
        <b>Burst Bud</b>
        <span className="scene-drop" />
      </div>
      <span className={`import-version${s.pointer ? ' hover' : ''}`}>v{APP_VERSION}</span>
      {s.pointer && <Pointer at={VERSION_AT} down={s.down} />}
      {s.open && (
        <div className="scene-dialog">
          <strong>Changelog</strong>
          <span className="scene-dialog-body">
            <span>
              <i />
              <i />
              <i />
            </span>
            <span />
          </span>
        </div>
      )}
    </div>
  );
}
