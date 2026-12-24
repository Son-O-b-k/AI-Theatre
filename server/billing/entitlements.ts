// What a workspace may do, from its subscription and usage. Pure functions, no I/O.

import { LESSON_TOKENS, PLAN_ORDER, PLANS, type Feature, type PlanId } from '../../shared/plans'
import type { Subscription } from './repo'
import { testLimits } from './testLimits'

/** Statuses that keep paid access. `past_due` is the provider's retry window: a grace period. */
const ENTITLED = new Set(['trialing', 'active', 'past_due'])

/** The plan whose features apply right now. */
export function effectivePlan(subscription: Subscription | null, at = new Date()): PlanId {
  if (!subscription) return 'free'
  const time = at.toISOString()
  const paidUntil = subscription.currentPeriodEnd
  const entitled =
    ENTITLED.has(subscription.status) ||
    // Cancelled subscriptions keep access until the end of the period already paid for, and a
    // prepaid period (Pi payments) lasts exactly as long as was paid for.
    ((subscription.status === 'cancelled' || subscription.status === 'prepaid') && paidUntil !== null && time < paidUntil)
  if (!entitled) return 'free'
  // After a downgrade the customer keeps the higher plan they paid for until the period ends.
  const previous = subscription.previousPlan
  if (previous && subscription.previousPlanUntil && time < subscription.previousPlanUntil) {
    return PLAN_ORDER.indexOf(previous) > PLAN_ORDER.indexOf(subscription.plan) ? previous : subscription.plan
  }
  return subscription.plan
}

/** Usage resets each calendar month (UTC), for monthly and yearly plans alike. */
export function periodStart(at = new Date()): string {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1)).toISOString()
}

export interface Entitlements {
  plan: PlanId
  tokenAllowance: number
  tokensUsed: number
  /** Extra credits bought or given, in tokens: kept until used, and used once the month's allowance is. */
  extraTokens: number
  /** Generation is allowed while any allowance or extra credit is left; the request in flight may finish over it. */
  canGenerate: boolean
  /** Tokens a month with the workspace's own AI key; null when the plan does not limit them. */
  ownKeyAllowance: number | null
  ownKeyTokensUsed: number
  canGenerateOwnKey: boolean
  /** What the plan unlocks beyond lessons and seats. */
  features: Feature[]
}

export function entitlements(plan: PlanId, tokensUsed: number, ownKeyTokensUsed = 0, extraTokens = 0): Entitlements {
  // A test copy caps every plan (./testLimits.ts).
  const cap = testLimits()?.lessons ?? null
  const capped = (lessons: number) => (cap === null ? lessons : Math.min(lessons, cap))
  const tokenAllowance = capped(PLANS[plan].lessons) * LESSON_TOKENS
  const ownLessons = PLANS[plan].ownKeyLessons
  const ownKeyAllowance = ownLessons === null ? (cap === null ? null : cap * LESSON_TOKENS) : capped(ownLessons) * LESSON_TOKENS
  return {
    plan,
    tokenAllowance,
    tokensUsed,
    extraTokens,
    canGenerate: tokensUsed < tokenAllowance || extraTokens > 0,
    ownKeyAllowance,
    ownKeyTokensUsed,
    canGenerateOwnKey: PLANS[plan].allows.includes('ownProviders') && (ownKeyAllowance === null || ownKeyTokensUsed < ownKeyAllowance),
    features: PLANS[plan].allows,
  }
}
