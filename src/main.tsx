import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import posthog from 'posthog-js'
import { PostHogErrorBoundary, PostHogProvider, setupReactErrorHandler } from '@posthog/react'
import '@fontsource-variable/inter'
import './index.css'
import App from './App.tsx'
import { initAnalytics } from './lib/analytics'
import { CrashScreen, CrashTest } from './components/CrashScreen'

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
