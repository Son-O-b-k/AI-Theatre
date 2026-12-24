// Checks that the workspace's plan includes a feature (shared/plans.ts), for routes that need one.

import { createMiddleware } from 'hono/factory'
import { HTTPException } from 'hono/http-exception'
import { PLAN_ORDER, PLANS, type Feature } from '../shared/plans'
import type { Billing } from './billing/service'
import type { AppEnv } from './routes/context'

/** The cheapest plan that includes `feature`, for the upgrade message; none when no plan sells it. */
export const planFor = (feature: Feature) => {
  const id = PLAN_ORDER.find((plan) => PLANS[plan].allows.includes(feature))
  return id ? PLANS[id] : undefined
}

/** Why a workspace may not use `feature`: the plan to upgrade to, or that this edition doesn't offer it. */
export function notOnPlan(feature: Feature, what: string): string {
  const plan = planFor(feature)
  return plan ? `${what} is part of the ${plan.name} plan. Upgrade to use it.` : `${what} isn't available in AI Theatre for Pi.`
}

export async function hasFeature(billing: Billing, workspaceId: string, feature: Feature): Promise<boolean> {
  return (await billing.entitlements(workspaceId)).features.includes(feature)
}

export function requireFeature(billing: Billing, feature: Feature, what: string) {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (!(await hasFeature(billing, c.var.account.workspaceId, feature))) {
      throw new HTTPException(402, { message: notOnPlan(feature, what) })
    }
    await next()
  })
}
