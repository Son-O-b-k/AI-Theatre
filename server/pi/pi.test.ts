import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { LESSON_TOKENS } from '../../shared/plans'
import { accountForSession, createSession, piSignIn, signIn, type Account } from '../accounts'
import { setManualPlan } from '../admin/plans'
import { DevBillingProvider } from '../billing/providers/dev'
import { Billing } from '../billing/service'
import type { Db } from '../db'
import { confirmDeletion, deleteAccount } from '../account-deletion'
import { shareProject } from '../shares'
import * as store from '../store'
import { addWorkspaceProvider } from '../workspace-providers'
import { freshDb } from '../test-db'
import type { PiApi, PiPayment } from './api'
import { approvePayment, completePayment, grantPlan, paymentsForAdmin, resumePayment, settlePayment } from './payments'

const DAY = 24 * 60 * 60 * 1000

/** Pi's Platform API, in memory: payments move through approve and complete like the real one. */
function fakePi() {
  const payments = new Map<string, PiPayment>()
  const calls = { approve: 0, complete: 0, cancel: [] as string[] }
  const api: PiApi = {
    me: async (token) => {
      if (token !== 'token-for-ada') throw Object.assign(new Error('401'), { status: 401 })
      return { uid: 'uid-ada', username: 'ada' }
    },
    payment: async (id) => structuredClone(payments.get(id)!),
    approve: async (id) => {
      calls.approve++
      payments.get(id)!.status.developer_approved = true
      return structuredClone(payments.get(id)!)
    },
    complete: async (id, txid) => {
      calls.complete++
      const p = payments.get(id)!
      if (p.transaction?.txid !== txid) throw new Error('400 wrong txid')
      if (p.status.developer_completed) throw new Error('400 already completed')
      p.status.developer_completed = true
      return structuredClone(p)
    },
    cancel: async (id) => {
      calls.cancel.push(id)
      // As Pi answers: an app may not cancel a payment the payer started once it has approved it.
      if (payments.get(id)!.status.developer_approved) throw new Error('403 You are not allowed to cancel this payment (you may only cancel app-to-user payments)')
      payments.get(id)!.status.cancelled = true
      return structuredClone(payments.get(id)!)
    },
  }
  const create = (id: string, amount: number, metadata: unknown, user = 'uid-ada') =>
    payments.set(id, {
      identifier: id,
      user_uid: user,
      amount,
      memo: 'AI Theatre',
      metadata,
      direction: 'user_to_app',
      network: 'Pi Testnet',
      status: { developer_approved: false, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false },
      transaction: null,
    })
  /** The person signs in their wallet: the payment gets a transaction, which Pi then verifies. */
  const send = (id: string, verified = true) => {
    const p = payments.get(id)!
    p.transaction = { txid: `tx-${id}`, verified, _link: '' }
    p.status.transaction_verified = verified
  }
  return { api, calls, create, send, payments }
}

describe('Pi', () => {
  let db: Db
  let billing: Billing
  let pi: ReturnType<typeof fakePi>
  let ada: Account

  beforeEach(async () => {
    process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'pi-'))
    db = await freshDb()
    billing = new Billing(db, new DevBillingProvider())
    pi = fakePi()
    ada = await piSignIn(db, await pi.api.me('token-for-ada'))
  })

  afterEach(() => db.close())

  /** A whole payment: approve, send, complete. */
  const pay = async (id: string, amount: number, plan: string, interval: string) => {
    pi.create(id, amount, { plan, interval })
    await approvePayment(db, pi.api, ada, id)
    pi.send(id)
    await completePayment(db, pi.api, ada, id, `tx-${id}`)
  }

  test('signing in with Pi makes one account, keeps the username up to date, and has no password', async () => {
    const again = await piSignIn(db, { uid: 'uid-ada', username: 'ada_lovelace' })
    assert.equal(again.userId, ada.userId)
    assert.equal(again.workspaceId, ada.workspaceId)
    assert.equal(again.emailVerified, true)
    const row = await db.get<{ pi_username: string; email: string }>('SELECT pi_username, email FROM users WHERE id = ?', ada.userId)
    assert.equal(row!.pi_username, 'ada_lovelace')
    await assert.rejects(signIn(db, row!.email, 'pi'), /Wrong email or password/)
  })

  test('a new Pi uid (another app registration) keeps the account its username already has', async () => {
    const before = await piSignIn(db, { uid: 'uid-grace', username: 'grace' })
    const moved = await piSignIn(db, { uid: 'uid-grace-new-registration', username: 'grace' })
    assert.equal(moved.userId, before.userId)
    assert.equal(moved.workspaceId, before.workspaceId)
    // The new uid is the account's now, so the next sign-in finds it directly.
    assert.equal((await piSignIn(db, { uid: 'uid-grace-new-registration', username: 'grace' })).userId, before.userId)
    // A username shared by two accounts says nothing about who this is: a new account, as before.
    const one = await piSignIn(db, { uid: 'uid-twin-1', username: 'twin-1' })
    const two = await piSignIn(db, { uid: 'uid-twin-2', username: 'twin-2' })
    await db.run("UPDATE users SET pi_username = 'twin' WHERE id IN (?, ?)", one.userId, two.userId)
    const third = await piSignIn(db, { uid: 'uid-twin-3', username: 'twin' })
    assert.ok(![one.userId, two.userId].includes(third.userId))
  })

  test('a payment buys a month of the plan, granted once however often completion is retried', async () => {
    await pay('p1', 15, 'creator', 'month')
    await completePayment(db, pi.api, ada, 'p1', 'tx-p1')
    await completePayment(db, pi.api, ada, 'p1', 'tx-p1')
    const recorded = await db.get<{ memo: string; txid: string }>('SELECT memo, txid FROM pi_payments WHERE id = ?', 'p1')
    assert.deepEqual([recorded?.memo, recorded?.txid], ['AI Theatre', 'tx-p1'], 'the memo Pi showed and the transaction are kept')
    const s = await billing.summary(ada.workspaceId)
    assert.equal(s.plan, 'creator')
    const days = (Date.parse(s.subscription!.currentPeriodEnd!) - Date.now()) / DAY
    assert.ok(days > 29.9 && days < 30.1, `about 30 days, got ${days}`)
    assert.deepEqual(pi.calls, { approve: 1, complete: 1, cancel: [] })
  })

  test('a pack of credits is paid once on any plan, added once, and kept apart from the plan', async () => {
    await pay('p1', 15, 'creator', 'month')
    pi.create('pack', 15, { pack: 'credits-30' })
    await approvePayment(db, pi.api, ada, 'pack')
    pi.send('pack')
    await completePayment(db, pi.api, ada, 'pack', 'tx-pack')
    await completePayment(db, pi.api, ada, 'pack', 'tx-pack')
    const s = await billing.summary(ada.workspaceId)
    assert.deepEqual([s.plan, s.extraTokens], ['creator', 30 * LESSON_TOKENS], 'the plan is untouched; the credits are added once')
    const row = await db.get<{ plan: string | null; interval: string | null; pack: string }>('SELECT plan, interval, pack FROM pi_payments WHERE id = ?', 'pack')
    assert.deepEqual([row?.plan, row?.interval, row?.pack], [null, null, 'credits-30'], 'a pack is not a plan')
    pi.create('cheap-pack', 1, { pack: 'credits-100' })
    await assert.rejects(approvePayment(db, pi.api, ada, 'cheap-pack'), /costs 45 Pi/)
  })

  test('the price, the payer and the plan are checked before approving', async () => {
    pi.create('cheap', 1, { plan: 'pro', interval: 'month' })
    await assert.rejects(approvePayment(db, pi.api, ada, 'cheap'), /costs 39 Pi/)
    pi.create('teams', 400, { plan: 'teams', interval: 'month' })
    await assert.rejects(approvePayment(db, pi.api, ada, 'teams'), /not for an AI Theatre plan/)
    pi.create('theirs', 15, { plan: 'creator', interval: 'month' }, 'uid-someone-else')
    await assert.rejects(approvePayment(db, pi.api, ada, 'theirs'), /someone else/)
    assert.equal(pi.calls.approve, 0)
    // Refused payments of her own are cancelled so they do not block her next one; someone else's is left alone.
    assert.deepEqual(pi.calls.cancel, ['cheap', 'teams'])
  })

  test('nothing is granted before the transaction is sent', async () => {
    pi.create('p1', 15, { plan: 'creator', interval: 'month' })
    await approvePayment(db, pi.api, ada, 'p1')
    await assert.rejects(completePayment(db, pi.api, ada, 'p1', 'tx-made-up'), /not been sent/)
    assert.equal((await billing.summary(ada.workspaceId)).plan, 'free')
  })

  test('nothing is completed or granted until Pi has verified the transaction', async () => {
    pi.create('p1', 15, { plan: 'creator', interval: 'month' })
    await approvePayment(db, pi.api, ada, 'p1')
    pi.send('p1', false)
    await assert.rejects(completePayment(db, pi.api, ada, 'p1', 'tx-p1'), /not confirmed this transaction yet/)
    assert.equal(pi.calls.complete, 0)
    assert.equal((await billing.summary(ada.workspaceId)).plan, 'free')
  })

  test('paying again extends the plan; a higher plan keeps the value of the days left; a lower one waits', async () => {
    const at = new Date()
    await grantPlan(db, ada.workspaceId, 'creator', 'month', at)
    const extended = await grantPlan(db, ada.workspaceId, 'creator', 'month', at)
    assert.equal(Math.round((Date.parse(extended) - at.getTime()) / DAY), 60)

    // 60 days of Creator (15 Pi a month) are worth about 23 days of Pro (39 Pi a month).
    const upgraded = await grantPlan(db, ada.workspaceId, 'pro', 'month', at)
    assert.equal(Math.round((Date.parse(upgraded) - at.getTime()) / DAY), 30 + 23)

    pi.create('down', 15, { plan: 'creator', interval: 'month' })
    await assert.rejects(approvePayment(db, pi.api, ada, 'down'), /Choose Creator after it ends/)
  })

  test('a plan arranged directly with us cannot be overwritten by a Pi payment', async () => {
    await setManualPlan(db, ada.workspaceId, 'teams', 10, new Date(Date.now() + 365 * DAY))
    pi.create('p1', 39, { plan: 'pro', interval: 'month' })
    await assert.rejects(approvePayment(db, pi.api, ada, 'p1'), /arranged with us directly/)
  })

  test('a payment left half-way is finished at the next sign-in; one never sent stays open until the payer cancels it, as Pi allows no other way', async () => {
    pi.create('sent', 150, { plan: 'creator', interval: 'year' })
    await approvePayment(db, pi.api, ada, 'sent')
    pi.send('sent')
    pi.create('unsent', 15, { plan: 'creator', interval: 'month' })
    await approvePayment(db, pi.api, ada, 'unsent')

    assert.equal(await resumePayment(db, pi.api, ada, 'unsent'), 'open', 'Pi refuses to cancel it for her')
    assert.deepEqual(pi.calls.cancel, ['unsent'])
    pi.payments.get('unsent')!.status.user_cancelled = true
    assert.equal(await resumePayment(db, pi.api, ada, 'unsent'), 'already cancelled', 'once she cancels it in Pi')
    assert.equal((await billing.summary(ada.workspaceId)).plan, 'free')
    assert.equal(await resumePayment(db, pi.api, ada, 'sent'), 'completed')
    assert.equal(await resumePayment(db, pi.api, ada, 'sent'), 'already completed')
    const s = await billing.summary(ada.workspaceId)
    assert.deepEqual([s.plan, s.subscription?.interval], ['creator', 'year'])

    pi.create('theirs', 15, { plan: 'creator', interval: 'month' }, 'uid-someone-else')
    await assert.rejects(resumePayment(db, pi.api, ada, 'theirs'), /someone else/)
    assert.deepEqual(pi.calls.cancel, ['unsent'], 'not even tried on their behalf')
  })

  test('an admin settles payments by id from what Pi says, even one we never recorded, and sees them listed', async () => {
    // Sent, but the approval call never reached us (the app closed): we have no record of it.
    pi.create('lost', 15, { plan: 'creator', interval: 'month' })
    pi.payments.get('lost')!.status.developer_approved = true
    pi.send('lost')
    assert.deepEqual(await settlePayment(db, pi.api, 'lost'), { outcome: 'completed', userId: ada.userId })
    assert.equal((await billing.summary(ada.workspaceId)).plan, 'creator')

    pi.create('stuck', 15, { plan: 'creator', interval: 'month' })
    await approvePayment(db, pi.api, ada, 'stuck')
    assert.equal((await settlePayment(db, pi.api, 'stuck')).outcome, 'open')
    pi.payments.get('stuck')!.status.user_cancelled = true
    assert.equal((await settlePayment(db, pi.api, 'stuck')).outcome, 'already cancelled')

    pi.create('stranger', 15, { plan: 'creator', interval: 'month' }, 'uid-never-signed-in')
    pi.send('stranger')
    await assert.rejects(settlePayment(db, pi.api, 'stranger'), /Nobody with this Pi account/)

    const list = await paymentsForAdmin(db, null, 50, 0)
    assert.deepEqual(list.counts, { approved: 0, completed: 1, cancelled: 1 })
    const rows = list.payments.map((p) => [p.id, p.status, p.who]).sort((x, y) => x[0]!.localeCompare(y[0]!))
    assert.deepEqual(rows, [['lost', 'completed', '@ada'], ['stuck', 'cancelled', '@ada']])
    assert.equal((await paymentsForAdmin(db, 'completed', 50, 0)).payments[0]!.txid, 'tx-lost')
  })

  test('a prepaid plan ends on its date', async () => {
    const at = new Date()
    const until = await grantPlan(db, ada.workspaceId, 'pro', 'month', at)
    assert.equal((await billing.entitlements(ada.workspaceId, new Date(Date.parse(until) - DAY))).plan, 'pro')
    assert.equal((await billing.entitlements(ada.workspaceId, new Date(Date.parse(until) + 1000))).plan, 'free')
  })

  test('deleting the account removes everything about the person, and keeps only anonymous payment records', async () => {
    await pay('p1', 15, 'creator', 'month')
    const project = { id: 'p1', name: 'Tides', createdAt: '', updatedAt: '', outputs: [] }
    await store.writeProject(ada.workspaceId, 'p1', project)
    await shareProject(db, ada, 'p1')
    await addWorkspaceProvider(db, ada.workspaceId, { label: 'Mine', kind: 'openai', apiKey: 'sk-mine', models: ['m'] })
    const { token } = await createSession(db, ada.userId)

    // A Pi user has no password: they confirm by typing their Pi username.
    await assert.rejects(confirmDeletion(db, ada, { password: 'pi' }), /Type ada exactly/)
    await confirmDeletion(db, ada, { text: 'ADA' })
    await deleteAccount(db, ada.userId)

    assert.equal(await accountForSession(db, token), null, 'signed out everywhere')
    assert.equal(await store.readProject(ada.workspaceId, 'p1'), null, 'lessons gone')
    for (const table of ['shares', 'workspace_providers', 'subscriptions', 'members', 'usage']) {
      assert.equal((await db.all(`SELECT 1 FROM ${table} WHERE workspace_id = ?`, ada.workspaceId)).length, 0, table)
    }
    const user = await db.get<{ pi_uid: string | null; pi_username: string | null }>('SELECT pi_uid, pi_username FROM users WHERE id = ?', ada.userId)
    assert.deepEqual({ ...user }, { pi_uid: null, pi_username: null }, 'no Pi identity left')
    assert.equal((await db.all('SELECT 1 FROM pi_payments WHERE id = ?', 'p1')).length, 1, 'the payment record stays')

    const fresh = await piSignIn(db, { uid: 'uid-ada', username: 'ada' })
    assert.notEqual(fresh.userId, ada.userId, 'signing in again starts a new account')
    assert.equal((await billing.summary(fresh.workspaceId)).plan, 'free')
  })
})
