// Deleting an account, from the app. Everything that identifies the person goes: their Pi id and
// username (or email), sessions, lessons, recordings (their narration clips within a day), exports,
// AI keys, brand and share links.
// Payment records stay, as the privacy policy says, but they no longer point to anyone: the user
// and workspace rows they reference are emptied, not removed.

import { AccountError, workspacesOf } from './accounts'
import { sweepClips } from './clips'
import type { Db } from './db'
import * as store from './store'

/** Tables that hold a workspace's own data, all removed with it. Children before parents. */
const WORKSPACE_TABLES = [
  'job_outputs',
  'jobs',
  'exports',
  'shares',
  'usage',
  'checkouts',
  'workspace_providers',
  'sso_logins',
  'sso_connections',
  'invitations',
  'subscriptions',
  'sessions',
  'members',
]

export async function deleteAccount(db: Db, userId: string): Promise<void> {
  const workspaces = await workspacesOf(db, userId)
  const owned = workspaces.filter((w) => w.role === 'owner')
  for (const w of owned) {
    const members = await db.get<{ n: number | string }>('SELECT COUNT(*) AS n FROM members WHERE workspace_id = ?', w.id)
    if (Number(members?.n) > 1) throw new AccountError(`Other people work in “${w.name}”. Remove them first, then delete your account.`)
  }

  await db.transaction(async (tx) => {
    for (const w of owned) {
      for (const table of WORKSPACE_TABLES) await tx.run(`DELETE FROM ${table} WHERE workspace_id = ?`, w.id)
      await tx.run("UPDATE workspaces SET name = 'Deleted', brand = NULL WHERE id = ?", w.id)
    }
    // What this person left in other workspaces.
    await tx.run('DELETE FROM shares WHERE created_by = ?', userId)
    await tx.run('DELETE FROM invitations WHERE invited_by = ?', userId)
    await tx.run('DELETE FROM tokens WHERE user_id = ?', userId)
    await tx.run('DELETE FROM sessions WHERE user_id = ?', userId)
    await tx.run('DELETE FROM members WHERE user_id = ?', userId)
    await tx.run(
      "UPDATE users SET email = ?, password_hash = 'deleted', email_verified_at = NULL, pi_uid = NULL, pi_username = NULL WHERE id = ?",
      `deleted-${userId}@deleted.invalid`,
      userId,
    )
  })
  // Files last: if this fails the account is already gone, and the files are unreachable.
  for (const w of owned) await store.deleteWorkspaceFiles(w.id)
  // Their narration is shared storage: remove what no other lesson uses. Clips from the last hour
  // wait for the daily sweep, as another lesson may be recording the same line right now.
  sweepClips(db, 60 * 60 * 1000).catch((error) => console.error('Could not remove narration clips:', error))
}
