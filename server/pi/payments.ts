// Plans paid in Pi. A payment buys a month or a year of a plan at its fixed Pi price (shared/plans.ts);
// there are no renewals, so the plan is "prepaid" until a date and paying again adds time.
//
// Pi's flow (https://github.com/pi-apps/pi-platform-docs/blob/master/payments.md):
//   1. the app calls Pi.createPayment; Pi asks our server to approve it      → approvePayment
//   2. the person signs the transaction in their wallet
//   3. Pi asks our server to complete it with the transaction id            → completePayment
// The plan is granted only once Pi has verified the transaction and accepted the completion.
// A payment left half-way is offered again at the next sign-in → resumePayment: finished if it was
// sent, cancelled with Pi if not and Pi allows it (Pi lets a person have only one open payment, so an
// abandoned one would block the next; once approved, only the payer can cancel it). Admins settle the same way from the dashboard → settlePayment

import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { PLAN_ORDER, PLANS, type Interval, type PlanId } from '../../shared/plans'
import type { Account } from '../accounts'
import { workspacesOf } from '../accounts'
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
  status: 'approved' | 'completed' | 'cancelled'
  memo: string | null
}

type Payer = Pick<Account, 'userId' | 'workspaceId'>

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
export async function approvePayment(db: Db, pi: PiApi, account: Payer, paymentId: string): Promise<void> {
  const uid = await piUidOf(db, account.userId)
  const payment = await pi.payment(paymentId)
  // Someone else's payment is refused and left alone: cancelling it would let anyone spoil it.
  if (payment.user_uid !== uid) fail(403, 'This payment belongs to someone else.')
  let checked: PiPaymentMetadata
  try {
    checked = await checkPurchase(db, account.workspaceId, payment)
  } catch (error) {
    // Their own payment, refused: cancel it with Pi so it does not block their next one.
    if (!payment.status.developer_approved && !payment.status.cancelled && !payment.status.user_cancelled) await pi.cancel(paymentId).catch(() => {})
    throw error
  }
  const { plan, interval } = checked

  await db.run(
    `INSERT INTO pi_payments (id, workspace_id, user_id, plan, interval, amount, status, created_at, memo)
     VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?) ON CONFLICT (id) DO NOTHING`,
    paymentId, account.workspaceId, account.userId, plan, interval, String(payment.amount), now(), payment.memo ?? null,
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
export async function completePayment(db: Db, pi: PiApi, account: Payer, paymentId: string, txid?: string): Promise<void> {
  const row = await db.get<PaymentRow>('SELECT * FROM pi_payments WHERE id = ? AND user_id = ?', paymentId, account.userId)
  if (!row) return fail(404, 'We have no record of this payment.')
  if (row.status === 'completed') return

  let payment = await pi.payment(paymentId)
  const transaction = payment.transaction?.txid ?? fail(400, 'This payment has not been sent yet.')
  if (txid && txid !== transaction) fail(400, 'The transaction does not match this payment.')
  // Pi checks the transaction on the blockchain against the payment; nothing is completed before.
  if (!payment.transaction!.verified || !payment.status.transaction_verified) fail(409, 'Pi has not confirmed this transaction yet. Try again in a minute.')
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

/**
 * `open`: approved but never sent, and Pi lets only the payer cancel a payment they started, so it
 * stays open until they cancel it in Pi or Pi lets it lapse.
 */
export type Settled = 'completed' | 'cancelled' | 'already completed' | 'already cancelled' | 'open'

/** Finishes a payment that was sent; cancels one that never was, where Pi allows. Shared by people and admins. */
async function settle(db: Db, pi: PiApi, payer: Payer, payment: PiPayment): Promise<Settled> {
  const id = payment.identifier
  // Payments recorded before memos were kept get theirs whenever Pi is asked about them again.
  if (payment.memo) await db.run('UPDATE pi_payments SET memo = ? WHERE id = ? AND memo IS NULL', payment.memo, id)
  const row = await db.get<PaymentRow>('SELECT * FROM pi_payments WHERE id = ?', id)
  if (row?.status === 'completed') return 'already completed'
  if (payment.status.cancelled || payment.status.user_cancelled) {
    await db.run("UPDATE pi_payments SET status = 'cancelled' WHERE id = ? AND status = 'approved'", id)
    return 'already cancelled'
  }
  if (!payment.transaction) {
    // Pi refuses once we have approved it (only the payer may cancel then); it stays open.
    if (!(await pi.cancel(id).then(() => true, () => false))) return 'open'
    await db.run("UPDATE pi_payments SET status = 'cancelled' WHERE id = ? AND status = 'approved'", id)
    return 'cancelled'
  }
  if (!row) await approvePayment(db, pi, payer, id)
  await completePayment(db, pi, payer, id)
  return 'completed'
}

/** A payment the Pi SDK reports as unfinished when the person signs in or pays again. */
export async function resumePayment(db: Db, pi: PiApi, account: Payer, paymentId: string): Promise<Settled> {
  const payment = await pi.payment(paymentId)
  if (payment.user_uid !== (await piUidOf(db, account.userId))) fail(403, 'This payment belongs to someone else.')
  return settle(db, pi, account, payment)
}

/**
 * An admin settles a payment from the dashboard, by its Pi payment id: Pi's own record decides.
 * Works for payments we never recorded too (the approval failed), credited to the payer's workspace.
 */
export async function settlePayment(db: Db, pi: PiApi, paymentId: string): Promise<{ outcome: Settled; userId: string }> {
  const payment = await pi.payment(paymentId)
  const row = await db.get<PaymentRow>('SELECT * FROM pi_payments WHERE id = ?', paymentId)
  const user = await db.get<{ id: string }>('SELECT id FROM users WHERE pi_uid = ?', payment.user_uid)
  if (!user) return fail(409, 'Nobody with this Pi account has signed in to AI Theatre.')
  const workspaceId = row?.workspace_id ?? (await workspacesOf(db, user.id)).find((w) => w.role === 'owner')?.id
  if (!workspaceId) return fail(409, 'The payer owns no workspace to credit.')
  return { outcome: await settle(db, pi, { userId: user.id, workspaceId }, payment), userId: user.id }
}

export interface PiPaymentView {
  id: string
  userId: string
  who: string
  workspaceId: string
  workspace: string
  plan: PlanId
  interval: Interval
  amount: number
  status: PaymentRow['status']
  txid: string | null
  /** What Pi showed the payer; null for payments recorded before memos were kept. */
  memo: string | null
  createdAt: string
  completedAt: string | null
}

/** Recent payments for the dashboard, newest first, with how many there are in each state. */
export async function paymentsForAdmin(db: Db, status: PaymentRow['status'] | null, limit: number, offset: number) {
  const where = status ? 'WHERE p.status = ?' : ''
  const args = status ? [status] : []
  const rows = await db.all<{ id: string; user_id: string; pi_username: string | null; email: string; workspace_id: string; name: string; plan: PlanId; interval: Interval; amount: string; status: PaymentRow['status']; txid: string | null; memo: string | null; created_at: string; completed_at: string | null }>(
    `SELECT p.*, u.pi_username, u.email, w.name FROM pi_payments p JOIN users u ON u.id = p.user_id JOIN workspaces w ON w.id = p.workspace_id
     ${where} ORDER BY p.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
    ...args,
  )
  const counts = { approved: 0, completed: 0, cancelled: 0 }
  for (const row of await db.all<{ status: PaymentRow['status']; n: number | string }>('SELECT status, COUNT(*) AS n FROM pi_payments GROUP BY status')) counts[row.status] = Number(row.n)
  const payments: PiPaymentView[] = rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    who: r.pi_username ? `@${r.pi_username}` : r.email,
    workspaceId: r.workspace_id,
    workspace: r.name,
    plan: r.plan,
    interval: r.interval,
    amount: Number(r.amount),
    status: r.status,
    txid: r.txid,
    memo: r.memo,
    createdAt: r.created_at,
    completedAt: r.completed_at,
  }))
  return { total: status ? counts[status] : counts.approved + counts.completed + counts.cancelled, counts, payments }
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
