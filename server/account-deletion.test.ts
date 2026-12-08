// Run with `npm test`. Deleting an account removes exactly what it alone owns, refuses when that
// would lose someone else's work or money, and needs the password again. Reviews wait for an admin.
// TEST_DATABASE_URL=postgres://... runs them against Postgres.

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { accountForSession, createSession, markVerified, signUp, type Account } from './accounts'
import { confirmDeletion, deleteAccount, deletionPlan } from './account-deletion'
import { setManualPlan } from './admin/plans'
import { saveSubscription } from './billing/repo'
import type { Db } from './db'
import { deleteReview, moderateReview, publishedReviews, reviewOf, reviewsForAdmin, saveReview } from './reviews'
import { acceptInvitation, invite } from './teams'
import { freshDb } from './test-db'

const count = async (db: Db, sql: string, ...params: string[]) => Number((await db.get<{ n: number }>(sql, ...params))?.n ?? 0)
const inAYear = () => new Date(Date.now() + 365 * 86_400_000)

describe('account deletion', () => {
  let db: Db
  let ada: Account
  let dataDir: string

  beforeEach(async () => {
    db = await freshDb()
    dataDir = await mkdtemp(join(tmpdir(), 'deletion-'))
    process.env.DATA_DIR = dataDir
    ada = await signUp(db, 'ada@example.com', 'first password')
  })

  afterEach(() => db.close())

  /** Bob joins Ada's workspace (it needs seats: an invoiced Teams plan). */
  async function bobJoinsAda(): Promise<Account> {
    await setManualPlan(db, ada.workspaceId, 'teams', 5, inAYear())
    const bob = await signUp(db, 'bob@example.com', 'bob password')
    const { token } = await invite(db, ada, 'bob@example.com')
    await acceptInvitation(db, bob, token)
    return bob
  }

  test('removes the user, their own workspace with its rows and files, and signs them out', async () => {
    const { token } = await createSession(db, ada.userId)
    const folder = join(dataDir, 'workspaces', ada.workspaceId, 'projects')
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'p1.json'), '{}')
    await db.run("INSERT INTO usage (workspace_id, kind, tokens, created_at) VALUES (?, 'lesson', 10, ?)", ada.workspaceId, new Date().toISOString())
    await db.run("INSERT INTO jobs (id, workspace_id, project_id, mode, prompt, status, created_at) VALUES ('j1', ?, 'p1', 'lesson', 'x', 'done', ?)", ada.workspaceId, new Date().toISOString())
    await db.run("INSERT INTO job_outputs (id, job_id, workspace_id, project_id, output, created_at) VALUES ('o1', 'j1', ?, 'p1', '{}', ?)", ada.workspaceId, new Date().toISOString())
    await db.run("INSERT INTO shares (id, workspace_id, project_id, created_by, created_at) VALUES ('s1', ?, 'p1', ?, ?)", ada.workspaceId, ada.userId, new Date().toISOString())
    await markVerified(db, ada.userId)
    await saveReview(db, { ...ada, emailVerified: true }, { rating: 5, comment: 'Lovely', author: 'Ada' })

    const removed = await deleteAccount(db, ada.userId)
    assert.deepEqual(removed.workspaces.map((w) => w.id), [ada.workspaceId])
    assert.equal(await accountForSession(db, token), null)
    for (const table of ['users', 'workspaces', 'members', 'sessions', 'usage', 'jobs', 'job_outputs', 'shares', 'reviews', 'subscriptions']) {
      assert.equal(await count(db, `SELECT COUNT(*) AS n FROM ${table}`), 0, table)
    }
    assert.equal(existsSync(join(dataDir, 'workspaces', ada.workspaceId)), false)
    // The address can be used again.
    await signUp(db, 'ada@example.com', 'a new password')
  })

  test('a member leaves the workspaces they were invited to; their links pass to its owner', async () => {
    const bob = await bobJoinsAda()
    await db.run("INSERT INTO shares (id, workspace_id, project_id, created_by, created_at) VALUES ('s1', ?, 'p1', ?, ?)", ada.workspaceId, bob.userId, new Date().toISOString())

    const plan = await deletionPlan(db, bob.userId)
    assert.deepEqual(plan.leaves.map((w) => w.id), [ada.workspaceId])
    assert.equal(plan.workspaces.length, 1) // Bob's own

    await deleteAccount(db, bob.userId)
    assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM members WHERE workspace_id = ?', ada.workspaceId), 1)
    assert.equal((await db.get<{ created_by: string }>("SELECT created_by FROM shares WHERE id = 's1'"))?.created_by, ada.userId)
    assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM workspaces WHERE id = ?', ada.workspaceId), 1)
  })

  test('refuses while the user owns a team with other members, and changes nothing', async () => {
    await bobJoinsAda()
    await assert.rejects(deleteAccount(db, ada.userId), /still has other members/)
    assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM users'), 2)
    assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM members WHERE workspace_id = ?', ada.workspaceId), 2)
  })

  test('refuses while a paid subscription would renew; a cancelled one does not stop it', async () => {
    const subscription = {
      workspaceId: ada.workspaceId, provider: 'dev', providerSubscriptionId: 'sub_1', customerId: null, plan: 'creator' as const, interval: 'month' as const,
      status: 'active' as const, currentPeriodEnd: inAYear().toISOString(), cancelAtPeriodEnd: false, previousPlan: null, previousPlanUntil: null,
      discountCode: null, portalUrl: null, seats: null,
    }
    await saveSubscription(db, subscription)
    await assert.rejects(deletionPlan(db, ada.userId), /set to renew/)
    await saveSubscription(db, { ...subscription, cancelAtPeriodEnd: true })
    await deleteAccount(db, ada.userId)
    assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM subscriptions'), 0)
  })

  test('refuses while a lesson is being written', async () => {
    await db.run("INSERT INTO jobs (id, workspace_id, project_id, mode, prompt, status, created_at) VALUES ('j1', ?, 'p1', 'lesson', 'x', 'running', ?)", ada.workspaceId, new Date().toISOString())
    await assert.rejects(deleteAccount(db, ada.userId), /being written/)
  })

  test('the person confirms with their password, or their email where single sign-on is enforced', async () => {
    await assert.rejects(confirmDeletion(db, ada, { password: 'wrong' }), /password is not right/)
    await assert.rejects(confirmDeletion(db, ada, {}), /password is not right/)
    await confirmDeletion(db, ada, { password: 'first password' })
    // An account with no usable password is refused, not an error.
    await db.run("UPDATE users SET password_hash = 'none' WHERE id = ?", ada.userId)
    await assert.rejects(confirmDeletion(db, ada, { password: 'none' }), /password is not right/)

    const sso = await signUp(db, 'sam@school.edu', 'unusable password')
    await db.run("INSERT INTO sso_connections (workspace_id, domain, issuer, client_id, client_secret, enforced, created_at) VALUES (?, 'school.edu', 'https://id', 'c', 's', 1, ?)", ada.workspaceId, new Date().toISOString())
    await assert.rejects(confirmDeletion(db, sso, { text: 'other@school.edu' }), /Type sam@school.edu exactly/)
    await confirmDeletion(db, sso, { text: ' Sam@School.edu ' })
  })
})

describe('reviews', () => {
  let db: Db
  let ada: Account

  beforeEach(async () => {
    db = await freshDb()
    ada = { ...(await signUp(db, 'ada@example.com', 'first password')), emailVerified: true }
  })

  afterEach(() => db.close())

  test('one review per user, private until an admin publishes it, never showing the email', async () => {
    await assert.rejects(saveReview(db, { ...ada, emailVerified: false }, { rating: 5, comment: '', author: '' }), /confirm your email/)
    await saveReview(db, ada, { rating: 4, comment: 'Clear lessons', author: '' })
    const again = await saveReview(db, ada, { rating: 5, comment: '  Even better  ', author: 'Ada, teacher' })
    assert.deepEqual({ rating: again.rating, comment: again.comment, status: again.status }, { rating: 5, comment: 'Even better', status: 'pending' })
    assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM reviews'), 1)
    assert.equal((await publishedReviews(db)).count, 0)

    const [pending] = (await reviewsForAdmin(db, 'pending', 50, 0)).reviews
    assert.equal(pending.email, 'ada@example.com')
    await moderateReview(db, pending.id, 'published', 'ops@example.com')
    const shown = await publishedReviews(db)
    assert.deepEqual(shown, { count: 1, average: 5, reviews: [{ rating: 5, comment: 'Even better', author: 'Ada, teacher', date: shown.reviews[0].date }] })
    assert.ok(!JSON.stringify(shown).includes('ada@example.com'))

    // Changing it hides it again until an admin looks.
    await saveReview(db, ada, { rating: 2, comment: 'Changed my mind', author: 'Ada' })
    assert.equal((await publishedReviews(db)).count, 0)
    assert.equal((await reviewOf(db, ada.userId))?.status, 'pending')

    await deleteReview(db, ada.userId)
    assert.equal(await reviewOf(db, ada.userId), null)
  })

  test('ratings must be whole stars from 1 to 5', async () => {
    await assert.rejects(saveReview(db, ada, { rating: 0, comment: '', author: '' }), /1 to 5 stars/)
    await assert.rejects(saveReview(db, ada, { rating: 3.5, comment: '', author: '' }))
    await assert.rejects(db.run("INSERT INTO reviews (id, user_id, rating, created_at, updated_at) VALUES ('r', ?, 9, 'x', 'x')", ada.userId))
  })

  test('the admin list counts each status and the average uses published reviews only', async () => {
    const bob = { ...(await signUp(db, 'bob@example.com', 'bob password')), emailVerified: true }
    await saveReview(db, ada, { rating: 5, comment: 'Great', author: '' })
    await saveReview(db, bob, { rating: 1, comment: 'Spam', author: '' })
    const { reviews } = await reviewsForAdmin(db, null, 50, 0)
    await moderateReview(db, reviews.find((r) => r.email === 'ada@example.com')!.id, 'published', 'ops@example.com')
    await moderateReview(db, reviews.find((r) => r.email === 'bob@example.com')!.id, 'hidden', 'ops@example.com')
    const listed = await reviewsForAdmin(db, null, 50, 0)
    assert.deepEqual(listed.counts, { pending: 0, published: 1, hidden: 1 })
    assert.equal(listed.total, 2)
    assert.equal((await publishedReviews(db)).average, 5)
    assert.equal(await moderateReview(db, 'nope', 'hidden', 'ops@example.com'), null)
  })
})
