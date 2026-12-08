// Plans sold by quote and invoice (Teams, or any plan agreed outside the app): switched on, extended
// and ended by us, from the admin dashboard or the command line (cli.ts), not the payment service.

import type { PlanId } from '../../shared/plans'
import { saveSubscription, subscriptionFor } from '../billing/repo'
import type { Db } from '../db'

export const MANUAL_PROVIDER = 'manual'

/** Puts the workspace on `plan` until `until`, billed outside the app. */
export async function setManualPlan(db: Db, workspaceId: string, plan: PlanId, seats: number | null, until: Date): Promise<void> {
  const existing = await subscriptionFor(db, workspaceId)
  await saveSubscription(db, {
    workspaceId,
    provider: MANUAL_PROVIDER,
    providerSubscriptionId: `manual-${workspaceId}`,
    customerId: existing?.customerId ?? null,
    plan,
    interval: 'year',
    status: 'active',
    currentPeriodEnd: until.toISOString(),
    cancelAtPeriodEnd: false,
    previousPlan: null,
    previousPlanUntil: null,
    discountCode: null,
    portalUrl: null,
    seats,
  })
}

export async function endManualPlan(db: Db, workspaceId: string): Promise<void> {
  const existing = await subscriptionFor(db, workspaceId)
  if (existing?.provider !== MANUAL_PROVIDER) throw new Error('That workspace is not on an invoiced plan.')
  await saveSubscription(db, { ...existing, status: 'expired' })
}

/** Moves an invoiced plan's end date on by `months`. */
export async function extendManualPlan(db: Db, workspaceId: string, months: number): Promise<Date> {
  const existing = await subscriptionFor(db, workspaceId)
  if (existing?.provider !== MANUAL_PROVIDER) throw new Error('That workspace is not on an invoiced plan.')
  const from = existing.currentPeriodEnd && new Date(existing.currentPeriodEnd) > new Date() ? new Date(existing.currentPeriodEnd) : new Date()
  from.setMonth(from.getMonth() + months)
  await saveSubscription(db, { ...existing, status: 'active', currentPeriodEnd: from.toISOString() })
  return from
}
