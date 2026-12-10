import { useEffect, useState } from 'react'
import { analyticsEnvironment } from '../lib/analytics'

/** Shown by the error boundary after a crash. */
export function CrashScreen() {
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
export function CrashTest() {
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
