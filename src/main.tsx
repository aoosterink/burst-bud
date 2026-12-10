import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import posthog from 'posthog-js'
import { PostHogErrorBoundary, PostHogProvider, setupReactErrorHandler } from '@posthog/react'
import './index.css'
import App from './App.tsx'
import { analyticsEnvironment, initAnalytics } from './lib/analytics'

// Before the first render: the gates decide whether this Visit sends anything at all.
initAnalytics()

// Crashes: React's root callbacks plus one error boundary. PostHog drops them when stats are off.
const logged = (error: unknown) => console.error(error)
const reportCrash = setupReactErrorHandler(posthog, (_event, error) => logged(error))

createRoot(document.getElementById('root')!, {
  onUncaughtError: reportCrash,
  onRecoverableError: (error, info) => reportCrash(error, { componentStack: info.componentStack ?? '' }),
  // Caught by the boundary below, which reports it.
  onCaughtError: logged,
}).render(
  <StrictMode>
    <PostHogProvider client={posthog}>
      <PostHogErrorBoundary fallback={<CrashScreen />}>
        <App />
        <CrashTest />
      </PostHogErrorBoundary>
    </PostHogProvider>
  </StrictMode>,
)

function CrashScreen() {
  return (
    <div className="boot">
      <strong className="logo">Burst Bud</strong>
      <span className="muted small">Something went wrong. Reload the page to pick up where you left off: your labels are saved.</span>
      <button className="primary" onClick={() => location.reload()}>
        Reload
      </button>
    </div>
  )
}

/** Dev override only: the smoke test forces a crash with `window.dispatchEvent(new Event('burst:test-crash'))`. */
function CrashTest() {
  const [crash, setCrash] = useState(false)
  useEffect(() => {
    if (analyticsEnvironment() !== 'dev') return
    const on = () => setCrash(true)
    window.addEventListener('burst:test-crash', on)
    return () => window.removeEventListener('burst:test-crash', on)
  }, [])
  if (crash) throw new Error('Test crash')
  return null
}
