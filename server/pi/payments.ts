// Plans paid in Pi. A payment buys a month or a year of a plan at its fixed Pi price (shared/plans.ts);
// there are no renewals, so the plan is "prepaid" until a date and paying again adds time.
//
// Pi's flow (https://github.com/pi-apps/pi-platform-docs/blob/master/payments.md):
//   1. the app calls Pi.createPayment; Pi asks our server to approve it      → approvePayment
//   2. the person signs the transaction in their wallet
//   3. Pi asks our server to complete it with the transaction id            → completePayment
// The plan is granted only once Pi has accepted the completion. A payment left half-way (the app
// closed after step 2) is offered again at the next sign-in and finished then  → resumePayment

import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { PLAN_ORDER, PLANS, type Interval, type PlanId } from '../../shared/plans'
import type { Account } from '../accounts'
import { effectivePlan } from '../billing/entitlements'
import { saveSubscription, subscriptionFor } from '../billing/repo'
import { now, type Db } from '../db'
import type { PiApi, PiPayment } from './api'

export const PI_PROVIDER = 'pi'

/** What the app puts in a payment's metadata: which plan, for how long. */
export const PiPaymentMetadata = z.object({ plan: z.enum(['creator', 'pro']), interval: z.enum(['month', 'year']) })
export type PiPaymentMetadata = z.infer<typeof PiPaymentMetadata>

const DAY = 24 * 60 * 60 * 1000
const MONTH = 30 * DAY

/** The Pi price of a plan, or null when it is not sold for Pi. */
export const piPrice = (plan: PlanId, interval: Interval) => PLANS[plan].piPrice?.[interval] ?? null

const fail = (status: 400 | 403 | 404 | 409, message: string): never => {
  throw new HTTPException(status, { message })
}

interface PaymentRow {
  id: string
  workspace_id: string
  user_id: string
  plan: PlanId
  interval: Interval
  amount: string
  status: 'approved' | 'completed'
}

async function piUidOf(db: Db, userId: string): Promise<string> {
  const row = await db.get<{ pi_uid: string | null }>('SELECT pi_uid FROM users WHERE id = ?', userId)
  return row?.pi_uid ?? fail(403, 'Sign in with Pi to pay in Pi.')
}

/** Refuses what the workspace cannot buy right now; returns the checked plan and period. */
async function checkPurchase(db: Db, workspaceId: string, payment: PiPayment): Promise<PiPaymentMetadata> {
  if (payment.direction !== 'user_to_app') fail(400, 'This is not a payment to AI Theatre.')
  if (payment.status.cancelled || payment.status.user_cancelled) fail(400, 'This payment was cancelled.')
  const parsed = PiPaymentMetadata.safeParse(payment.metadata)
  if (!parsed.success) return fail(400, 'This payment is not for an AI Theatre plan.')
  const { plan, interval } = parsed.data
  const price = piPrice(plan, interval)
  // Amounts are compared to the price list, never taken from the browser.
  if (price === null || Math.abs(payment.amount - price) > 1e-7) fail(400, `${PLANS[plan].name} costs ${price} Pi a ${interval}.`)

  const current = await subscriptionFor(db, workspaceId)
  const active = effectivePlan(current)
  if (active !== 'free' && current?.provider !== PI_PROVIDER) {
    fail(409, `This workspace's ${PLANS[active].name} plan is arranged with us directly, so it can't be paid in Pi.`)
  }
  if (active !== 'free' && PLAN_ORDER.indexOf(plan) < PLAN_ORDER.indexOf(active)) {
    fail(409, `You have ${PLANS[active].name} until ${current!.currentPeriodEnd!.slice(0, 10)}. Choose ${PLANS[plan].name} after it ends.`)
  }
  return parsed.data
}

/** Step 1: check the payment against the price list and the person, record it, and approve it with Pi. */
export async function approvePayment(db: Db, pi: PiApi, account: Account, paymentId: string): Promise<void> {
  const uid = await piUidOf(db, account.userId)
  const payment = await pi.payment(paymentId)
  if (payment.user_uid !== uid) fail(403, 'This payment belongs to someone else.')
  const { plan, interval } = await checkPurchase(db, account.workspaceId, payment)

  await db.run(
    `INSERT INTO pi_payments (id, workspace_id, user_id, plan, interval, amount, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'approved', ?) ON CONFLICT (id) DO NOTHING`,
    paymentId, account.workspaceId, account.userId, plan, interval, String(payment.amount), now(),
  )
  const row = await db.get<PaymentRow>('SELECT * FROM pi_payments WHERE id = ?', paymentId)
  if (row!.workspace_id !== account.workspaceId) fail(409, 'This payment was started in another workspace.')
  if (!payment.status.developer_approved) await pi.approve(paymentId)
}

/**
 * Step 3: complete the payment with Pi, then grant the plan. The Pi SDK retries this step, and an
 * interrupted payment is resumed later, so the plan is granted exactly once: by whichever call
 * moves the payment from approved to completed.
 */
export async function completePayment(db: Db, pi: PiApi, account: Account, paymentId: string, txid?: string): Promise<void> {
  const row = await db.get<PaymentRow>('SELECT * FROM pi_payments WHERE id = ? AND user_id = ?', paymentId, account.userId)
  if (!row) return fail(404, 'We have no record of this payment.')
  if (row.status === 'completed') return

  let payment = await pi.payment(paymentId)
  const transaction = payment.transaction?.txid ?? fail(400, 'This payment has not been sent yet.')
  if (txid && txid !== transaction) fail(400, 'The transaction does not match this payment.')
  if (!payment.status.developer_completed) {
    try {
      payment = await pi.complete(paymentId, transaction)
    } catch (error) {
      // A retry may have completed it a moment ago; anything else means it is not paid.
      payment = await pi.payment(paymentId)
      if (!payment.status.developer_completed) throw error
    }
  }

  await db.transaction(async (tx) => {
    const claimed = await tx.run(
      "UPDATE pi_payments SET status = 'completed', txid = ?, completed_at = ? WHERE id = ? AND status = 'approved'",
      transaction, now(), paymentId,
    )
    if (claimed === 1) await grantPlan(tx, row.workspace_id, row.plan, row.interval)
  })
}

/** A payment Pi reports as unfinished at sign-in: finish it if it was sent, otherwise leave it to lapse. */
export async function resumePayment(db: Db, pi: PiApi, account: Account, paymentId: string): Promise<void> {
  const payment = await pi.payment(paymentId)
  if (!payment.transaction || payment.status.cancelled || payment.status.user_cancelled) return
  const known = await db.get('SELECT 1 FROM pi_payments WHERE id = ?', paymentId)
  if (!known) await approvePayment(db, pi, account, paymentId)
  await completePayment(db, pi, account, paymentId)
}

/**
 * Adds the period paid for. The same plan again extends it from its end date. A higher plan starts
 * now, and the days left on the lower one are converted at the two plans' monthly prices.
 */
export async function grantPlan(db: Db, workspaceId: string, plan: PlanId, interval: Interval, at = new Date()): Promise<string> {
  const current = await subscriptionFor(db, workspaceId)
  const end = current?.provider === PI_PROVIDER && current.currentPeriodEnd ? new Date(current.currentPeriodEnd) : null
  const left = end && effectivePlan(current, at) !== 'free' ? Math.max(0, end.getTime() - at.getTime()) : 0
  const carried = current && left > 0 && current.plan !== plan ? (left * piPrice(current.plan, 'month')!) / piPrice(plan, 'month')! : left
  const until = new Date(at.getTime() + carried + (interval === 'year' ? 12 : 1) * MONTH).toISOString()
  await saveSubscription(db, {
    workspaceId,
    provider: PI_PROVIDER,
    providerSubscriptionId: `pi-${workspaceId}`,
    customerId: null,
    plan,
    interval,
    status: 'prepaid',
    currentPeriodEnd: until,
    cancelAtPeriodEnd: true,
    previousPlan: null,
    previousPlanUntil: null,
    discountCode: null,
    portalUrl: null,
    seats: null,
  })
  return until
}
