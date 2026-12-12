import { PLANS } from '../shared/plans'
import type { BillingSummary } from '../shared/protocol'

const DAY = 24 * 60 * 60 * 1000
/** How early the reminder starts, and how long after the end it still says the plan has ended. */
export const REMIND_DAYS = 5
export const ENDED_DAYS = 7

export interface PlanEnding {
  /** Changes when there is something new to say, so a dismissed reminder stays dismissed until then. */
  key: string
  message: string
}

/**
 * A reminder that a plan paid in Pi is about to end, or just has. Pi payments never renew by
 * themselves (server/pi/payments.ts), so without this a plan would simply stop one day.
 */
export function planEnding(billing: BillingSummary, now = new Date()): PlanEnding | null {
  const s = billing.subscription
  if (!s || s.status !== 'prepaid' || !s.currentPeriodEnd || s.plan === 'free') return null
  const end = new Date(s.currentPeriodEnd)
  const left = end.getTime() - now.getTime()
  const name = PLANS[s.plan].name
  const date = end.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })
  if (left > REMIND_DAYS * DAY || left < -ENDED_DAYS * DAY) return null
  if (left <= 0)
    return { key: `${s.currentPeriodEnd}:ended`, message: `Your ${name} plan ended on ${date}, so you're on the free plan. Pay again to get ${name} back.` }
  const days = Math.ceil(left / DAY)
  // A second reminder on the last day, even if the first was dismissed.
  const when = days <= 1 ? 'tomorrow' : `in ${days} days, on ${date}`
  return {
    key: `${s.currentPeriodEnd}:${days <= 1 ? 'last' : 'soon'}`,
    message: `Your ${name} plan ends ${when}. It doesn't renew by itself: pay again to keep it, and the time is added to what you have left.`,
  }
}
