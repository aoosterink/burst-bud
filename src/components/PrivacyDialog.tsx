import { useEffect, useRef, useState } from 'react';
import { setSetting, useSettings } from '../lib/settings';
import { PRIVACY_EVENT } from '../lib/privacy';

const PUBLIC_STATS_URL = 'https://eu.posthog.com/shared/dtra6aU5ULqNZsAJHVK05eHxNUkFpA';

export function Privacy() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(PRIVACY_EVENT, show);
    return () => window.removeEventListener(PRIVACY_EVENT, show);
  }, []);
  return open ? <PrivacyDialog onClose={() => setOpen(false)} /> : null;
}

/** What is tracked and how to say no: the disclosure, in the style of What's new. */
function PrivacyDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { shareStats } = useSettings();

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="sc-panel whats-new privacy"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="privacy-title"
    >
      <header className="sc-head">
        <h2 id="privacy-title">Privacy</h2>
        <button className="btn subtle" onClick={onClose} autoFocus>
          Close
        </button>
      </header>
      <div className="privacy-body">
        <h3>I never see your files</h3>
        <p>Burst Bud runs entirely in your browser. Your files, file names, folder names and anything inside them are never uploaded.</p>

        <h3>What is tracked</h3>
        <p>
          Solving users' issues is a pain in the ass. Most people won't reach out, and those that do won't likely send me the technical details needed to solve an issue.
          That's why I track the things below.
        </p>
        <ul>
          <li>What features you use + shortcuts used</li>
          <li>
            Relevant input stats: how many files, which file types, camera and lens model, burst sizes. Never names, dates or locations. Counts are rounded for extra
            anonymity.
          </li>
          <li>
            Your setup: browser, operating system, screen size, language and time zone. And roughly how long since your last visit (only the date is remembered in your
            browser).
          </li>
          <li>Speed: how long importing and saving take.</li>
          <li>Errors: what went wrong and where</li>
        </ul>
        <p>
          The stats go to PostHog and are stored in the EU for a year. Your IP address is never stored with the stats. The site is currently hosted on Vercel, which, like
          any host, keeps IP addresses in its server logs; how long is up to Vercel.
        </p>
        <p>
          Curious what everyone shoots with? The totals are public:{' '}
          <a href={PUBLIC_STATS_URL} target="_blank" rel="noreferrer">
            what to support ↗
          </a>
        </p>

        <h3>Rather not?</h3>
        <p>
          So... Laws are a thing... You can switch off the tracking in your settings. If your browser sends Global Privacy Control or Do Not Track, then nothing is tracked
          to begin with.
        </p>
        <button className={`switch settings-row${shareStats ? ' on' : ''}`} role="switch" aria-checked={shareStats} onClick={() => setSetting('shareStats', !shareStats)}>
          <span className="switch-track" aria-hidden>
            <span className="switch-thumb" />
          </span>
          <span className="settings-label">
            Share anonymous stats
            <span className="muted">Helps me see what to fix. Never your files or their names.</span>
          </span>
        </button>

        <h3>The legal bits</h3>
        <p>
          I'm{' '}
          <a href="https://www.linkedin.com/in/alec-oosterink/" target="_blank" rel="noreferrer">
            Alec
          </a>
          , and I build Burst Bud in my spare time. I'm responsible for these stats: <a href="mailto:support@rappoklappo.com">support@rappoklappo.com</a>. The legal
          basis is legitimate interest: making the app better. No automated decisions, no profiling. PostHog and Vercel are US companies; data that crosses over is
          covered by the EU–US Data Privacy Framework.
        </p>
        <p>
          Nothing in the stats points back to you, so I can't look up, correct or delete "your" stats: there is no way to find them. The switch above is how you say no.
          If you think I've got something wrong, email me, or complain to your personal favourite data protection authority.
        </p>
      </div>
    </dialog>
  );
}
