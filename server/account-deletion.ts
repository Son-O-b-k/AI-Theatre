// Deleting an account, by its owner (Account settings) or by an admin (the admin API).
//
// Pi: payment records are kept, anonymous (the user and workspace rows they point at are emptied,
// not removed).
//
// What goes: the user, their sessions, links, review and library lessons, likes and reports, and every workspace they own alone, with
// that workspace's lessons, exports, brand, keys, usage and billing records, rows and files both.
// Workspaces they were invited into stay; they simply leave them.
//
// What stops it, with a plain reason, because each would otherwise lose someone else's work or money:
// - they own a workspace that still has other members (remove them first);
// - a subscription paid through the payment service would renew (cancel it first; access then
//   lasts to the end of the period, and the account can be deleted at any time);
// - a lesson is being written or exported in one of the workspaces that would go.
//
// Everything in the database happens in one transaction, so a failure leaves the account whole.
// Files are removed after it commits: a file left behind by a crash is unreachable and harmless.
// Narration clips no other lesson uses are swept up afterwards.

import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { MANUAL_PROVIDER } from './admin/plans'
import { AccountError, passwordMatches } from './accounts'
import { sweepClips } from './clips'
import { effectivePlan } from './billing/entitlements'
import { subscriptionFor } from './billing/repo'
import type { Db } from './db'
import { forgetUser } from './library'
import { ssoFor } from './sso'

const SAFE_ID = /^[\w-]{1,64}$/
const RENEWING = new Set<string>(['trialing', 'active', 'past_due'])

/** Rows that belong to a workspace, children before parents (foreign keys are enforced). */
const WORKSPACE_TABLES = [
  'credit_grants',
  'credit_balances',
  'quiz_answers',
  'job_outputs',
  'jobs',
  'exports',
  'shares',
  'invitations',
  'usage',
  'checkouts',
  'subscriptions',
  'workspace_providers',
  'sso_logins',
  'sso_connections',
  'members',
] as const

export interface DeletionPlan {
  /** Workspaces deleted with the account (owned, no other members). */
  workspaces: { id: string; name: string }[]
  /** Workspaces the user leaves. */
  leaves: { id: string; name: string }[]
}

/** What deleting the account would remove, or an AccountError saying why it cannot be deleted yet. */
export async function deletionPlan(db: Db, userId: string): Promise<DeletionPlan> {
  const memberships = await db.all<{ id: string; name: string; role: string; members: number | string }>(
    `SELECT w.id, w.name, m.role, (SELECT COUNT(*) FROM members o WHERE o.workspace_id = w.id) AS members
     FROM members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = ? ORDER BY w.created_at`,
    userId,
  )
  const owned = memberships.filter((m) => m.role === 'owner')
  const shared = owned.find((m) => Number(m.members) > 1)
  if (shared) {
    throw new AccountError(`You own "${shared.name}", which still has other members. Remove them from the team first, then delete your account.`)
  }
  for (const workspace of owned) {
    const subscription = await subscriptionFor(db, workspace.id)
    // Only a subscription the payment service will charge again: not an invoiced plan, not one
    // already cancelled, not one paid in advance for a fixed time.
    const renews =
      subscription && subscription.provider !== MANUAL_PROVIDER && RENEWING.has(subscription.status) && !subscription.cancelAtPeriodEnd && effectivePlan(subscription) !== 'free'
    if (renews) throw new AccountError('Your subscription is still set to renew. Cancel it under your plan first, then delete your account.')
    const busy = await db.get<{ kind: string }>(
      "SELECT 'lesson' AS kind FROM jobs WHERE workspace_id = ? AND status = 'running' UNION ALL SELECT 'export' FROM exports WHERE workspace_id = ? AND status = 'running'",
      workspace.id,
      workspace.id,
    )
    if (busy) throw new AccountError(`A ${busy.kind === 'lesson' ? 'lesson is being written' : 'lesson is being exported'} right now. Wait for it to finish, or stop it, then try again.`)
  }
  const strip = ({ id, name }: { id: string; name: string }) => ({ id, name })
  return { workspaces: owned.map(strip), leaves: memberships.filter((m) => m.role !== 'owner').map(strip) }
}

/** How the person confirms: their password, or, without a usable one, a text typed out exactly. */
export type Confirmation = { confirmWith: 'password' } | { confirmWith: 'text'; confirmText: string }

/**
 * The person deleting their own account proves it is them once more: their password, or, where
 * their organisation signs in only with single sign-on (no usable password), their email typed out.
 */
export async function confirmationFor(db: Db, user: { userId?: string; email: string }): Promise<Confirmation> {
  // Pi users have no password: they type their Pi username (or "delete", if Pi did not share one).
  const pi = user.userId ? await db.get<{ pi_uid: string | null; pi_username: string | null }>('SELECT pi_uid, pi_username FROM users WHERE id = ?', user.userId) : undefined
  if (pi?.pi_uid) return { confirmWith: 'text', confirmText: pi.pi_username ?? 'delete' }
  return (await ssoFor(db, user.email)).enforced ? { confirmWith: 'text', confirmText: user.email } : { confirmWith: 'password' }
}

export async function confirmDeletion(db: Db, user: { userId: string; email: string }, given: { password?: string; text?: string }): Promise<void> {
  const how = await confirmationFor(db, user)
  if (how.confirmWith === 'text') {
    if ((given.text ?? '').trim().toLowerCase() !== how.confirmText.toLowerCase()) throw new AccountError(`Type ${how.confirmText} exactly to confirm.`)
    return
  }
  if (!given.password || !(await passwordMatches(db, user.userId, given.password))) throw new AccountError('That password is not right.')
}

/** Deletes the account and what it alone owns. Returns what was removed. */
export async function deleteAccount(db: Db, userId: string): Promise<DeletionPlan> {
  const plan = await db.transaction(async (tx) => {
    // Checked again inside the transaction: a member may have joined since the person was asked.
    const plan = await deletionPlan(tx, userId)
    // Out of the library: what they published, and everything in the workspaces that go.
    await forgetUser(tx, userId, plan.workspaces.map((w) => w.id))
    for (const { id } of plan.workspaces) {
      // Sessions of anyone else pointing at the workspace fall back to their own (none should remain).
      await tx.run('UPDATE sessions SET workspace_id = NULL WHERE workspace_id = ?', id)
      for (const table of WORKSPACE_TABLES) await tx.run(`DELETE FROM ${table} WHERE workspace_id = ?`, id)
      // Pi payment records stay, as the privacy policy says, pointing at a nameless workspace.
      if (await tx.get('SELECT 1 FROM pi_payments WHERE workspace_id = ?', id)) await tx.run("UPDATE workspaces SET name = 'Deleted', brand = NULL WHERE id = ?", id)
      else await tx.run('DELETE FROM workspaces WHERE id = ?', id)
    }
    // Links they made and invitations they sent in workspaces that stay pass to that workspace's
    // owner; with no other owner to take them, they go.
    for (const [table, column] of [['shares', 'created_by'], ['invitations', 'invited_by']] as const) {
      const owner = `SELECT m.user_id FROM members m WHERE m.workspace_id = ${table}.workspace_id AND m.role = 'owner' AND m.user_id <> ?`
      await tx.run(`DELETE FROM ${table} WHERE ${column} = ? AND NOT EXISTS (${owner})`, userId, userId)
      await tx.run(`UPDATE ${table} SET ${column} = (${owner} LIMIT 1) WHERE ${column} = ?`, userId, userId)
    }
    for (const table of ['reviews', 'tokens', 'sessions', 'members']) await tx.run(`DELETE FROM ${table} WHERE user_id = ?`, userId)
    // With Pi payment records, the user row stays for them to point at, emptied of everything
    // that identifies the person (signing in with Pi again starts a new account).
    const gone = (await tx.get('SELECT 1 FROM pi_payments WHERE user_id = ?', userId))
      ? await tx.run(
          "UPDATE users SET email = ?, password_hash = 'deleted', email_verified_at = NULL, pi_uid = NULL, pi_username = NULL, suspended_at = NULL, suspended_reason = NULL WHERE id = ?",
          `deleted-${userId}@deleted.invalid`,
          userId,
        )
      : await tx.run('DELETE FROM users WHERE id = ?', userId)
    if (gone !== 1) throw new AccountError('No such account.')
    return plan
  })
  const root = resolve(process.env.DATA_DIR || 'data')
  for (const { id } of plan.workspaces) {
    if (SAFE_ID.test(id)) await rm(join(root, 'workspaces', id), { recursive: true, force: true }).catch((error) => console.error(`Could not remove the files of workspace ${id}:`, error))
  }
  // Narration clips are shared by content: remove those no lesson uses any more. Clips from the last
  // hour wait for the daily sweep, as another lesson may be recording the same line right now.
  sweepClips(db, 60 * 60 * 1000).catch((error) => console.error('Could not remove narration clips:', error))
  return plan
}
