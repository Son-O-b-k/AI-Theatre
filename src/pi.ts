// Pi Network's SDK in the browser (https://github.com/pi-apps/pi-platform-docs/blob/master/SDK_reference.md).
// It works inside Pi Browser (and Pi's sandbox for development); elsewhere the app's public pages
// still work, and signing in explains where to open it.

import { PLANS, type Interval } from '../shared/plans'
import type { BillingSummary, PiConfig } from '../shared/protocol'
import { api } from './api'

interface PiPaymentDTO {
  identifier: string
  transaction: { txid: string } | null
}

interface PiSdk {
  init(options: { version: string; sandbox?: boolean }): void
  authenticate(
    scopes: string[],
    onIncompletePaymentFound: (payment: PiPaymentDTO) => void,
  ): Promise<{ accessToken: string; user: { uid: string; username?: string } }>
  openUrlInSystemBrowser?(url: string): Promise<void>
  createPayment(
    data: { amount: number; memo: string; metadata: object },
    callbacks: {
      onReadyForServerApproval(paymentId: string): void
      onReadyForServerCompletion(paymentId: string, txid: string): void
      onCancel(paymentId: string): void
      onError(error: Error, payment?: PiPaymentDTO): void
    },
  ): void
}

declare global {
  interface Window {
    Pi?: PiSdk
  }
}

const SDK_URL = 'https://sdk.minepi.com/pi-sdk.js'
/** Outside Pi Browser, authenticate never answers; this long is enough to tell. */
const SIGN_IN_TIMEOUT_MS = 20_000

export const NOT_IN_PI_BROWSER = 'Open AI Theatre in Pi Browser to sign in with Pi.'

let ready: Promise<PiSdk> | null = null
let config: Promise<PiConfig> | null = null

export const piConfig = () => (config ??= api.piConfig())

/** Loads and starts the SDK once. */
function sdk(): Promise<PiSdk> {
  ready ??= (async () => {
    const { sandbox } = await piConfig()
    if (!window.Pi) {
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement('script')
        script.src = SDK_URL
        script.onload = () => resolve()
        script.onerror = () => reject(new Error('Could not load Pi. Check your connection and try again.'))
        document.head.append(script)
      })
    }
    window.Pi!.init({ version: '2.0', sandbox })
    return window.Pi!
  })()
  ready.catch(() => (ready = null))
  return ready
}

/** A payment Pi found unfinished while signing in; finished once there is a session to finish it with. */
let unfinished: PiPaymentDTO | null = null

/** Signs in with Pi: the SDK asks the person, and our server confirms the token with Pi. */
export async function signInWithPi(): Promise<void> {
  const pi = await sdk()
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(NOT_IN_PI_BROWSER)), SIGN_IN_TIMEOUT_MS))
  const { accessToken } = await Promise.race([
    pi.authenticate(['username', 'payments'], (payment) => {
      unfinished = payment
    }),
    timeout,
  ])
  await api.piSignIn(accessToken)
  // Finished if it was sent, cancelled if not: either way it no longer blocks a new payment.
  if (unfinished) {
    const { identifier } = unfinished
    unfinished = null
    await api.piResume(identifier).catch((error) => console.warn('Could not settle an earlier Pi payment:', error))
  }
}

/** Pays for a plan in Pi. Resolves with the new billing once the payment is complete; null if cancelled. */
export async function payWithPi(plan: 'creator' | 'pro', interval: Interval): Promise<BillingSummary | null> {
  const pi = await sdk()
  // Pi only asks for payments after authenticate in this page; signing in again is instant.
  let earlier: PiPaymentDTO | null = null
  await pi.authenticate(['username', 'payments'], (payment) => {
    earlier = payment
  })
  // Pi allows one open payment per person: settle an earlier one before starting this.
  if (earlier) {
    const { outcome, billing } = await api.piResume((earlier as PiPaymentDTO).identifier)
    // The earlier payment had been sent and is now complete: that was the purchase.
    if (outcome === 'completed') return billing
    // Approved but never sent: Pi lets only the payer cancel it, and allows one open payment at a time.
    if (outcome === 'open')
      throw new Error('Pi still has an unfinished payment of yours from earlier, which was never sent, and allows only one at a time. Cancel it in Pi, then try again.')
  }
  const amount = PLANS[plan].piPrice![interval]
  return new Promise((resolve, reject) => {
    pi.createPayment(
      { amount, memo: `AI Theatre ${PLANS[plan].name}, one ${interval}`, metadata: { plan, interval } },
      {
        onReadyForServerApproval: (paymentId) => {
          api.piApprove(paymentId).catch(reject)
        },
        onReadyForServerCompletion: (paymentId, txid) => {
          api.piComplete(paymentId, txid).then(resolve, reject)
        },
        onCancel: () => resolve(null),
        onError: (error) => reject(error),
      },
    )
  })
}

/** Pi Browser says so in its user agent. It cannot save files, so downloads go another way there. */
export const inPiBrowser = () => /PiBrowser/i.test(navigator.userAgent)

/**
 * Opens a link in the phone's own browser, which can save files. In an older Pi Browser without
 * that, it opens here instead, which is no worse than before.
 */
export async function openInSystemBrowser(url: string): Promise<void> {
  const absolute = new URL(url, location.origin).href
  try {
    const pi = await sdk()
    if (pi.openUrlInSystemBrowser) return await pi.openUrlInSystemBrowser(absolute)
  } catch {
    // fall through
  }
  location.href = absolute
}
