import { Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PLANS } from '../../shared/plans'
import { NOT_IN_PI_BROWSER, piConfig, signInWithPi } from '../pi'
import { AuthScreen } from './SignIn'
import { Button } from './ui/Button'

/** Pi apps sign in with Pi only: one button, which works in Pi Browser (or Pi's sandbox). */
export function PiSignIn({ onSignedIn }: { onSignedIn(): Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [testLessons, setTestLessons] = useState<number | null>(null)
  useEffect(() => {
    piConfig().then((config) => setTestLessons(config.testLimits?.lessons ?? null), () => {})
  }, [])
  const [error, setError] = useState<string | null>(null)

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      await signInWithPi()
      await onSignedIn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthScreen
      heading="Welcome to AI Theatre"
      intro={
        testLessons !== null
          ? `Sign in with your Pi account. This is the test version, paid in test Pi: ${testLessons} lesson credits a month on any plan.`
          : `Sign in with your Pi account. You start on the Free plan: ${PLANS.free.lessons} lesson credits a month.`
      }
    >
      <Button variant="primary" className="mt-8 w-full justify-center" disabled={busy} onClick={start}>
        {busy && <Loader2 className="size-4 animate-spin" />} Sign in with Pi
      </Button>
      {error && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      )}
      {error === NOT_IN_PI_BROWSER && (
        <p className="mt-2 text-sm text-dim">Pi Browser is the Pi Network app's browser. Open this page's address there.</p>
      )}
    </AuthScreen>
  )
}
