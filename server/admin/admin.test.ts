// Run with `npm test`. The admin API: nothing gets in without a correctly signed, fresh, unused
// request; suspensions take effect at once; invoiced plans change only as asked; all of it is audited.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { beforeEach, describe, test } from 'node:test'
import { Hono } from 'hono'
import { accountForSession, createSession, piSignIn, signIn, signUp } from '../accounts'
import { Billing } from '../billing/service'
import { DevBillingProvider } from '../billing/providers/dev'
import { saveSubscription, subscriptionFor } from '../billing/repo'
import type { Db } from '../db'
import { saveReview } from '../reviews'
import { freshDb } from '../test-db'
import { adminApiConfig, adminRoutes, type AdminApiConfig } from './api'
import { HEADERS, sign } from './signature'

const CONFIG: AdminApiConfig = { path: '/api/insider-test01', keyId: 'dashboard', secret: 'a-test-secret-that-is-long-enough-0123456789', allowedIps: [] }
const ACTOR = 'ops@example.com'

describe('admin API', () => {
  let db: Db
  let app: ReturnType<typeof adminRoutes>
  const sent: string[] = []

  beforeEach(async () => {
    db = await freshDb()
    sent.length = 0
    process.env.PUBLIC_URL = 'https://theatre.example'
    const mailer = { send: async (to: string) => void sent.push(to) }
    app = adminRoutes({ db, billing: new Billing(db, new DevBillingProvider()), providers: new Map(), mailer } as never, CONFIG)
  })

  /** A request as the dashboard sends it; `tamper` changes it after signing. */
  function call(method: string, path: string, body?: object, tamper: Partial<Record<string, string>> = {}, config = CONFIG) {
    const text = body ? JSON.stringify(body) : ''
    const timestamp = String(Date.now())
    const nonce = randomBytes(16).toString('hex')
    const signature = sign(config.secret, { method, path: `${CONFIG.path}${path}`, timestamp, nonce, actor: ACTOR, body: text })
    const headers: Record<string, string> = {
      [HEADERS.keyId]: config.keyId,
      [HEADERS.timestamp]: timestamp,
      [HEADERS.nonce]: nonce,
      [HEADERS.actor]: ACTOR,
      [HEADERS.signature]: signature,
      'content-type': 'application/json',
      ...tamper,
    }
    const request = new Request(`http://localhost${CONFIG.path}${path}`, { method, headers, body: text || undefined })
    return { send: () => mounted().fetch(request.clone()), request }
  }
  /** Mounted under its path as in the server, so the signed path matches. */
  const mounted = () => new Hono().route(CONFIG.path, app)

  test('a signature is the same here and in the dashboard repo (fixed example)', () => {
    const signature = sign('vector-secret-0123456789abcdef0123456789', {
      method: 'POST',
      path: '/api/admin/users/u1/suspend?x=1',
      timestamp: '1767225600000',
      nonce: 'abcdefghijklmnop',
      actor: 'admin@example.com',
      body: '{"reason":"spam"}',
    })
    assert.equal(signature, '959123d20d42c980caf75879176ec05ec07082bc66e83f79a9284fd76ad3e216')
  })

  test('switched off unless configured, and a weak secret is refused at start-up', async () => {
    assert.equal(adminApiConfig({}), null)
    assert.throws(() => adminApiConfig({ ADMIN_API_KEY_ID: 'x', ADMIN_API_SECRET: 'short' }), /at least 32/)
    const off = adminRoutes({ db } as never, null)
    assert.equal((await new Hono().route('/api/insider', off).request('/api/insider/overview')).status, 404)
    const secret = 'x'.repeat(32)
    assert.equal(adminApiConfig({ ADMIN_API_KEY_ID: 'x', ADMIN_API_SECRET: secret })?.path, '/api/insider')
    assert.equal(adminApiConfig({ ADMIN_API_KEY_ID: 'x', ADMIN_API_SECRET: secret, ADMIN_API_PATH: '/api/insider-7f3a9c/' })?.path, '/api/insider-7f3a9c')
    for (const bad of ['/admin', '/api/a', '/api/x/../y', '/api/has space']) assert.throws(() => adminApiConfig({ ADMIN_API_KEY_ID: 'x', ADMIN_API_SECRET: secret, ADMIN_API_PATH: bad }), /ADMIN_API_PATH/)
  })

  test('only a correctly signed, fresh, unused request gets in; any other looks like a path that does not exist', async () => {
    assert.equal((await call('GET', '/overview').send()).status, 200)

    const refused = async (tamper: Partial<Record<string, string>>) => (await call('GET', '/overview', undefined, tamper).send()).status
    assert.equal(await refused({ [HEADERS.signature]: '0'.repeat(64) }), 404, 'wrong signature')
    assert.equal(await refused({ [HEADERS.keyId]: 'someone-else' }), 404, 'unknown key')
    assert.equal(await refused({ [HEADERS.actor]: 'intruder@example.com' }), 404, 'actor changed after signing')
    assert.equal(await refused({ [HEADERS.timestamp]: String(Date.now() - 10 * 60_000) }), 404, 'too old (and no longer matches)')
    const stale = call('GET', '/overview', undefined, {}, CONFIG)
    assert.equal((await stale.send()).status, 200)
    assert.equal((await stale.send()).status, 404, 'the same request sent twice')

    // A body altered after signing.
    const { request } = call('POST', '/users/nobody/suspend', { reason: 'spam account' })
    const altered = new Request(request, { body: JSON.stringify({ reason: 'something else' }) })
    assert.equal((await mounted().fetch(altered)).status, 404)

    // Unsigned, as a browser would try.
    const unsigned = await mounted().request(`${CONFIG.path}/overview`)
    assert.equal(unsigned.status, 404)
    assert.deepEqual(await unsigned.json(), { error: 'Not found' }, 'the same answer as any unknown /api path')
  })

  test('an address allow-list is enforced', async () => {
    app = adminRoutes({ db } as never, { ...CONFIG, allowedIps: ['10.0.0.1'] })
    assert.equal((await call('GET', '/overview').send()).status, 404)
  })

  test('suspending ends every session and refuses sign-in until lifted; both are audited', async () => {
    const ada = await signUp(db, 'ada@example.com', 'a strong password')
    const { token } = await createSession(db, ada.userId)
    assert.ok(await accountForSession(db, token))

    const found = await (await call('GET', '/users?q=ADA').send()).json()
    assert.deepEqual(found.users.map((u: { email: string }) => u.email), ['ada@example.com'])

    assert.equal((await call('POST', `/users/${ada.userId}/suspend`, { reason: 'x' }).send()).status, 400, 'a reason is required')
    const suspended = await (await call('POST', `/users/${ada.userId}/suspend`, { reason: 'Sending spam' }).send()).json()
    assert.equal(suspended.suspended.reason, 'Sending spam')
    assert.equal(await accountForSession(db, token), null, 'signed out at once')
    await assert.rejects(signIn(db, 'ada@example.com', 'a strong password'), /suspended/)
    await assert.rejects(signIn(db, 'ada@example.com', 'wrong password'), /Wrong email or password/, 'no hint without the password')

    await call('POST', `/users/${ada.userId}/unsuspend`).send()
    assert.ok(await signIn(db, 'ada@example.com', 'a strong password'))

    const log = await (await call('GET', `/audit?target=${ada.userId}`).send()).json()
    assert.deepEqual(log.map((entry: { action: string }) => entry.action), ['user.unsuspend', 'user.suspend'])
    assert.equal(log[1].actor, ACTOR)
    assert.equal(log[1].details.reason, 'Sending spam')
  })

  test('a Pi user is found by their Pi username, shown by it, and cannot sign in with Pi while suspended', async () => {
    const pioneer = await piSignIn(db, { uid: 'pi-uid-1', username: 'ada_pi' })
    const found = await (await call('GET', '/users?q=%40ada_pi').send()).json()
    assert.deepEqual(found.users.map((u: { email: string }) => u.email), ['@ada_pi (Pi)'])
    await call('POST', `/users/${pioneer.userId}/suspend`, { reason: 'Abusive lessons' }).send()
    await assert.rejects(piSignIn(db, { uid: 'pi-uid-1', username: 'ada_pi' }), /suspended/)
    await call('POST', `/users/${pioneer.userId}/unsuspend`).send()
    assert.ok(await piSignIn(db, { uid: 'pi-uid-1', username: 'ada_pi' }))
  })

  test('verification is re-sent only to an unconfirmed address', async () => {
    const ada = await signUp(db, 'ada@example.com', 'a strong password')
    assert.equal((await call('POST', `/users/${ada.userId}/resend-verification`).send()).status, 200)
    assert.deepEqual(sent, ['ada@example.com'])
    await db.run('UPDATE users SET email_verified_at = ? WHERE id = ?', new Date().toISOString(), ada.userId)
    assert.equal((await call('POST', `/users/${ada.userId}/resend-verification`).send()).status, 409)
  })

  test('invoiced plans are set, extended and ended; a plan paid online is not replaced without saying so', async () => {
    const ada = await signUp(db, 'ada@example.com', 'a strong password')
    const id = ada.workspaceId
    const set = await (await call('POST', `/workspaces/${id}/plan`, { plan: 'teams', months: 12, seats: 10, name: 'Lagos Science School' }).send()).json()
    assert.equal(set.billing.plan, 'teams')
    assert.equal(set.subscription.seats, 10)
    assert.equal(set.subscription.invoiced, true)
    assert.equal(set.name, 'Lagos Science School')

    const before = new Date((await subscriptionFor(db, id))!.currentPeriodEnd!)
    await call('POST', `/workspaces/${id}/plan/extend`, { months: 3 }).send()
    const after = new Date((await subscriptionFor(db, id))!.currentPeriodEnd!)
    assert.ok(after.getTime() - before.getTime() > 85 * 86_400_000, 'three months later')

    const ended = await (await call('POST', `/workspaces/${id}/plan/end`).send()).json()
    assert.equal(ended.billing.plan, 'free')

    // A workspace paying through the payment service.
    const bo = await signUp(db, 'bo@example.com', 'a strong password')
    const existing = (await subscriptionFor(db, id))!
    await saveSubscription(db, { ...existing, workspaceId: bo.workspaceId, provider: 'lemonsqueezy', providerSubscriptionId: 'ls-1', plan: 'creator', status: 'active', currentPeriodEnd: new Date(Date.now() + 86_400_000 * 20).toISOString() })
    assert.equal((await call('POST', `/workspaces/${bo.workspaceId}/plan`, { plan: 'teams', months: 12 }).send()).status, 409)
    assert.equal((await call('POST', `/workspaces/${bo.workspaceId}/plan`, { plan: 'teams', months: 12, replacePaid: true }).send()).status, 200)

    const log = await (await call('GET', '/audit').send()).json()
    assert.deepEqual(log.map((entry: { action: string }) => entry.action).slice(0, 4), ['workspace.set_plan', 'workspace.end_plan', 'workspace.extend_plan', 'workspace.set_plan'])
  })

  test('deleting a user needs a reason, follows the same rules as self-deletion, and is audited', async () => {
    const ada = await signUp(db, 'ada@example.com', 'a strong password')
    const preview = await (await call('GET', `/users/${ada.userId}/deletion`).send()).json()
    assert.deepEqual(preview.workspaces.map((w: { id: string }) => w.id), [ada.workspaceId])
    assert.equal((await call('POST', `/users/${ada.userId}/delete`, {}).send()).status, 400, 'a reason is required')

    await db.run("INSERT INTO jobs (id, workspace_id, project_id, mode, prompt, status, created_at) VALUES ('j1', ?, 'p', 'lesson', 'x', 'running', ?)", ada.workspaceId, new Date().toISOString())
    const refused = await call('POST', `/users/${ada.userId}/delete`, { reason: 'Asked by email' }).send()
    assert.equal(refused.status, 409)
    assert.match((await refused.json()).error, /being written/)

    await db.run("UPDATE jobs SET status = 'failed'")
    assert.equal((await call('POST', `/users/${ada.userId}/delete`, { reason: 'Asked by email' }).send()).status, 200)
    assert.equal((await call('GET', `/users/${ada.userId}`).send()).status, 404)
    const [entry] = await (await call('GET', `/audit?target=${ada.userId}`).send()).json()
    assert.equal(entry.action, 'user.delete')
    assert.equal(entry.details.email, 'ada@example.com')
    assert.equal(entry.details.reason, 'Asked by email')
  })

  test('reviews are listed by status and published or hidden, with the admin recorded', async () => {
    const ada = await signUp(db, 'ada@example.com', 'a strong password')
    await saveReview(db, { ...ada, emailVerified: true }, { rating: 4, comment: 'Clear', author: 'Ada' })
    assert.equal((await (await call('GET', '/overview').send()).json()).pendingReviews, 1)
    const pending = await (await call('GET', '/reviews?status=pending').send()).json()
    assert.equal(pending.total, 1)
    const published = await (await call('POST', `/reviews/${pending.reviews[0].id}/publish`).send()).json()
    assert.equal(published.status, 'published')
    assert.equal(published.moderatedBy, ACTOR)
    assert.equal((await call('POST', '/reviews/nope/hide').send()).status, 404)
    const [entry] = await (await call('GET', `/audit?target=${ada.userId}`).send()).json()
    assert.equal(entry.action, 'review.publish')
  })

  test('Pi payments are listed, and an admin settles one from what Pi says, recorded in the audit', async () => {
    const ada = await piSignIn(db, { uid: 'uid-ada', username: 'ada' })
    const payment = {
      identifier: 'pay1', user_uid: 'uid-ada', amount: 15, memo: 'AI Theatre Creator, one month', metadata: { plan: 'creator', interval: 'month' }, direction: 'user_to_app', network: 'Pi Testnet',
      status: { developer_approved: true, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false },
      transaction: null,
    }
    const cancelled: string[] = []
    const pi = {
      payment: async () => structuredClone(payment),
      cancel: async (id: string) => (cancelled.push(id), { ...payment, status: { ...payment.status, cancelled: true } }),
    }
    await db.run("INSERT INTO pi_payments (id, workspace_id, user_id, plan, interval, amount, status, created_at) VALUES ('pay1', ?, ?, 'creator', 'month', '15', 'approved', '2026-01-01T00:00:00Z')", ada.workspaceId, ada.userId)
    app = adminRoutes({ db, billing: new Billing(db, new DevBillingProvider()), providers: new Map(), pi } as never, CONFIG)

    assert.equal((await (await call('GET', '/overview').send()).json()).openPiPayments, 1, 'approved long ago and never finished')
    const listed = await (await call('GET', '/payments?status=approved').send()).json()
    assert.deepEqual([listed.total, listed.payments[0].who, listed.payments[0].amount, listed.payments[0].memo], [1, '@ada', 15, null], 'recorded before memos were kept')

    assert.deepEqual(await (await call('POST', '/payments/pay1/settle').send()).json(), { outcome: 'cancelled' }, 'never sent, so cancelled')
    assert.deepEqual(cancelled, ['pay1'])
    const after = await (await call('GET', '/payments').send()).json()
    assert.equal(after.payments[0].memo, 'AI Theatre Creator, one month', 'filled in from what Pi said when settling')
    assert.equal((await call('POST', '/payments/not%20an%20id/settle').send()).status, 400)
    const [entry] = await (await call('GET', `/audit?target=${ada.userId}`).send()).json()
    assert.deepEqual([entry.action, entry.details], ['payment.settle', { payment: 'pay1', outcome: 'cancelled' }])
  })


  test('library lessons are listed by status, hidden or shown again, with the admin recorded', async () => {
    const ada = await signUp(db, 'ada@example.com', 'a strong password')
    await db.run(
      "INSERT INTO library_lessons (share_id, workspace_id, project_id, user_id, title, topic, author, language, format, chapters, published_at) VALUES ('s1', ?, 'p1', ?, 'Light', 'science', 'Ada', 'English', 'landscape', 2, '2026-01-01')",
      ada.workspaceId,
      ada.userId,
    )
    await db.run("INSERT INTO library_reports (share_id, user_id, reason, created_at) VALUES ('s1', 'someone', 'Wrong facts', '2026-01-02')")
    assert.equal((await (await call('GET', '/overview').send()).json()).reportedLessons, 1)
    const reported = await (await call('GET', '/library?status=reported').send()).json()
    assert.deepEqual([reported.total, reported.lessons[0].title, reported.lessons[0].reasons], [1, 'Light', ['Wrong facts']])
    assert.deepEqual(await (await call('POST', '/library/s1/hide').send()).json(), { id: 's1', hidden: true })
    assert.equal((await (await call('GET', '/library?status=hidden').send()).json()).lessons[0].hiddenBy, ACTOR)
    await call('POST', '/library/s1/show').send()
    assert.deepEqual((await (await call('GET', '/library').send()).json()).counts, { visible: 1, hidden: 0, reported: 0 })
    assert.equal((await call('POST', '/library/nope/hide').send()).status, 404)
    const [entry] = await (await call('GET', `/audit?target=${ada.userId}`).send()).json()
    assert.equal(entry.action, 'library.show')
  })

  test('the privacy policy and terms are edited in any language, with every change audited', async () => {
    const overview = await (await call('GET', '/legal').send()).json()
    assert.deepEqual(overview.settings, { operator: '', contact: '' })
    assert.equal((await call('PUT', '/legal/settings', { operator: 'Ada Ltd', contact: 'not an email' }).send()).status, 400)
    assert.equal((await call('PUT', '/legal/settings', { operator: 'Ada Ltd', contact: 'hello@example.com' }).send()).status, 200)

    const start = await (await call('GET', '/legal/terms/fr').send()).json()
    assert.equal(start.lang, 'en', 'a new language starts from the English text')
    assert.match(start.body, /\{\{operator\}\}/, 'with the placeholders kept')
    const saved = await (await call('PUT', '/legal/terms/fr', { title: 'Conditions', body: 'Géré par {{operator}}.' }).send()).json()
    assert.deepEqual([saved.lang, saved.updatedBy], ['fr', ACTOR])
    assert.equal((await call('PUT', '/legal/cookies/fr', { title: 'x', body: 'y' }).send()).status, 400, 'only the two documents')
    assert.equal((await call('DELETE', '/legal/terms/fr').send()).status, 204)
    assert.equal((await call('DELETE', '/legal/terms/fr').send()).status, 409)
    const actions = (await (await call('GET', '/audit').send()).json()).map((e: { action: string }) => e.action)
    assert.deepEqual(actions.slice(0, 3), ['legal.delete', 'legal.save', 'legal.settings'])
  })

  test('health reports jobs, exports and the system', async () => {
    const health = await (await call('GET', '/health').send()).json()
    assert.equal(health.database, db.dialect)
    assert.deepEqual(health.jobs, { running: [], failedLast24h: [] })
    assert.ok(health.uptimeSeconds >= 0)
  })
})
