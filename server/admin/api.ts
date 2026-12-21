// The admin API, used only by the admin dashboard's server (its own repo, ai-theatre-dashboard).
//
// Off unless ADMIN_API_KEY_ID and ADMIN_API_SECRET (at least 32 characters) are set; then every
// request must be signed with that secret (signature.ts): a request that is unsigned, altered,
// older than five minutes or sent twice is refused before anything else runs. It lives at
// ADMIN_API_PATH (/api/insider unless set; pick your own, e.g. /api/insider-<random>), and every
// refusal looks exactly like a path that does not exist, so a stranger cannot tell it is there. ADMIN_API_ALLOWED_IPS
// (comma-separated) can also limit where requests may come from. Browsers never call this API:
// admins sign in to the dashboard, whose server signs each call and says which admin made it.
// Every change is written to the admin_audit table with that admin, what changed and from where.

import { getConnInfo } from '@hono/node-server/conninfo'
import { Hono, type Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z, ZodError } from 'zod'
import { PLANS, type PlanId } from '../../shared/plans'
import { AccountError, createVerificationLink, suspendUser, unsuspendUser, workspacesOf } from '../accounts'
import { deleteAccount, deletionPlan } from '../account-deletion'
import { effectivePlan } from '../billing/entitlements'
import { subscriptionFor } from '../billing/repo'
import { now, type Db } from '../db'
import { templates } from '../email/templates'
import { describeProvider } from '../providers'
import { paymentsForAdmin, settlePayment } from '../pi/payments'
import { deleteLegalDocument, Lang, LEGAL_KINDS, legalDocument, LegalInput, legalOverview, LegalSettingsInput, saveLegalDocument, saveLegalSettings } from '../legal'
import { libraryForAdmin, moderateLesson } from '../library'
import { moderateReview, REVIEW_STATUSES, reviewsForAdmin } from '../reviews'
import type { Deps } from '../routes/context'
import * as store from '../store'
import { endManualPlan, extendManualPlan, MANUAL_PROVIDER, setManualPlan } from './plans'
import { HEADERS, MAX_SKEW_MS, signatureMatches } from './signature'

export interface AdminApiConfig {
  /** Where it is mounted, e.g. /api/insider-7f3a9c. */
  path: string
  keyId: string
  secret: string
  allowedIps: string[]
}

export const DEFAULT_ADMIN_API_PATH = '/api/insider'

/** Where the admin API is mounted: ADMIN_API_PATH, checked, or /api/insider. */
export function adminApiPath(env = process.env): string {
  const path = (env.ADMIN_API_PATH?.trim() || DEFAULT_ADMIN_API_PATH).replace(/\/+$/, '')
  if (!/^\/api\/[A-Za-z0-9_-]{6,64}$/.test(path)) throw new Error('ADMIN_API_PATH must look like /api/insider-7f3a9c: /api/ and then 6 to 64 letters, digits, - or _.')
  return path
}

/** The admin API's settings from the environment, or null when it is switched off. */
export function adminApiConfig(env = process.env): AdminApiConfig | null {
  const keyId = env.ADMIN_API_KEY_ID?.trim()
  const secret = env.ADMIN_API_SECRET?.trim()
  if (!keyId || !secret) return null
  if (secret.length < 32) throw new Error('ADMIN_API_SECRET must be at least 32 characters (try: openssl rand -hex 32).')
  const allowedIps = (env.ADMIN_API_ALLOWED_IPS ?? '').split(',').map((ip) => ip.trim()).filter(Boolean)
  return { path: adminApiPath(env), keyId, secret, allowedIps }
}

type AdminEnv = { Variables: { actor: string; ip: string; body: unknown } }

const STARTED = new Date()
const MAX_NONCES = 50_000

/** The signed-request check: the only way in. */
function verified(config: AdminApiConfig) {
  const seen = new Map<string, number>()
  return async (c: Context<AdminEnv>, next: () => Promise<void>) => {
    const ip = clientIp(c)
    // Every refusal is the answer to a path that does not exist: a caller learns nothing, not even
    // that the API is here, let alone which part was wrong.
    const refuse = (): never => {
      throw new HTTPException(404, { message: 'Not found' })
    }
    if (config.allowedIps.length && !config.allowedIps.includes(ip)) refuse()

    const header = (name: string) => c.req.header(name) ?? ''
    const timestamp = header(HEADERS.timestamp)
    const nonce = header(HEADERS.nonce)
    const actor = header(HEADERS.actor)
    const at = Number(timestamp)
    if (header(HEADERS.keyId) !== config.keyId) refuse()
    if (!/^\d{13}$/.test(timestamp) || Math.abs(Date.now() - at) > MAX_SKEW_MS) refuse()
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(nonce) || !z.string().email().max(254).safeParse(actor).success) refuse()

    const url = new URL(c.req.url)
    const body = c.req.method === 'GET' ? '' : await c.req.text()
    if (!signatureMatches(config.secret, { method: c.req.method, path: url.pathname + url.search, timestamp, nonce, actor, body }, header(HEADERS.signature))) refuse()

    // A nonce is good once: a captured request cannot be sent again while its timestamp is fresh.
    const time = Date.now()
    for (const [old, expires] of seen) {
      if (expires > time && seen.size < MAX_NONCES) break
      seen.delete(old)
    }
    if (seen.has(nonce)) refuse()
    seen.set(nonce, time + 2 * MAX_SKEW_MS)

    c.set('actor', actor.toLowerCase())
    c.set('ip', ip)
    c.set('body', body ? JSON.parse(body) : {})
    c.header('cache-control', 'no-store')
    await next()
  }
}

function clientIp(c: Context): string {
  try {
    return getConnInfo(c).remote.address ?? ''
  } catch {
    return ''
  }
}

async function audit(db: Db, c: Context<AdminEnv>, action: string, target: string | null, details: Record<string, unknown> = {}): Promise<void> {
  await db.run(
    'INSERT INTO admin_audit (at, actor, action, target, details, ip) VALUES (?, ?, ?, ?, ?, ?)',
    now(),
    c.var.actor,
    action,
    target,
    JSON.stringify(details),
    c.var.ip,
  )
}

interface UserRow {
  id: string
  email: string
  created_at: string
  email_verified_at: string | null
  suspended_at: string | null
  suspended_reason: string | null
  pi_username: string | null
}

/** Pi users have no email: the address stored is a placeholder, so their Pi username is shown. */
const userView = (u: UserRow) => ({
  id: u.id,
  email: u.pi_username ? `@${u.pi_username} (Pi)` : u.email,
  piUsername: u.pi_username,
  createdAt: u.created_at,
  verified: u.email_verified_at !== null,
  suspended: u.suspended_at ? { at: u.suspended_at, reason: u.suspended_reason ?? '' } : null,
})

const Id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const PlanChange = z.object({
  plan: z.enum(Object.keys(PLANS) as [PlanId, ...PlanId[]]),
  months: z.number().int().min(1).max(36),
  seats: z.number().int().min(1).max(10_000).nullable().optional(),
  name: z.string().trim().min(1).max(120).optional(),
  /** Replaces a subscription paid through the payment service; only when the admin says so. */
  replacePaid: z.boolean().optional(),
})

export function adminRoutes(deps: Deps, config: AdminApiConfig | null) {
  const { db, billing, providers, mailer, pi } = deps
  const app = new Hono<AdminEnv>()
  if (!config) {
    app.all('*', (c) => c.json({ error: 'Not found' }, 404))
    return app
  }
  app.use('*', verified(config))
  // Plain answers for the dashboard; anything unexpected is logged here and not described there.
  app.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status)
    if (error instanceof ZodError) return c.json({ error: error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; ') }, 400)
    if (error instanceof SyntaxError) return c.json({ error: 'The request body is not valid JSON.' }, 400)
    console.error('Admin API:', error)
    return c.json({ error: 'Something went wrong on the app server; it has been logged.' }, 500)
  })

  const userOr404 = async (id: string) => {
    const user = await db.get<UserRow>('SELECT id, email, created_at, email_verified_at, suspended_at, suspended_reason, pi_username FROM users WHERE id = ?', Id.parse(id))
    if (!user) throw new HTTPException(404, { message: 'No such user.' })
    return user
  }
  const workspaceOr404 = async (id: string) => {
    const workspace = await db.get<{ id: string; name: string; created_at: string }>('SELECT id, name, created_at FROM workspaces WHERE id = ?', Id.parse(id))
    if (!workspace) throw new HTTPException(404, { message: 'No such workspace.' })
    return workspace
  }

  // ── Overview ────────────────────────────────────────────────────────────

  app.get('/overview', async (c) => {
    const count = async (sql: string, ...params: string[]) => Number((await db.get<{ n: number }>(sql, ...params))?.n ?? 0)
    const day = new Date(Date.now() - 86_400_000).toISOString()
    const week = new Date(Date.now() - 7 * 86_400_000).toISOString()
    const subscriptions = await db.all<{ workspace_id: string }>('SELECT workspace_id FROM subscriptions')
    const plans: Record<string, number> = {}
    for (const { workspace_id: id } of subscriptions) {
      const plan = effectivePlan(await subscriptionFor(db, id))
      if (plan !== 'free') plans[plan] = (plans[plan] ?? 0) + 1
    }
    const jobs = await db.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM jobs WHERE created_at > ? GROUP BY status', day)
    return c.json({
      users: await count('SELECT COUNT(*) AS n FROM users'),
      verifiedUsers: await count('SELECT COUNT(*) AS n FROM users WHERE email_verified_at IS NOT NULL'),
      suspendedUsers: await count('SELECT COUNT(*) AS n FROM users WHERE suspended_at IS NOT NULL'),
      signupsLast7Days: await count('SELECT COUNT(*) AS n FROM users WHERE created_at > ?', week),
      workspaces: await count('SELECT COUNT(*) AS n FROM workspaces'),
      paidWorkspaces: plans,
      pendingReviews: await count("SELECT COUNT(*) AS n FROM reviews WHERE status = 'pending'"),
      // Approved but not finished after 10 minutes: the person probably closed the app half-way.
      openPiPayments: await count(`SELECT COUNT(*) AS n FROM pi_payments WHERE status = 'approved' AND created_at < '${new Date(Date.now() - 10 * 60_000).toISOString()}'`),
      reportedLessons: await count('SELECT COUNT(*) AS n FROM library_lessons l WHERE EXISTS (SELECT 1 FROM library_reports r WHERE r.share_id = l.share_id)'),
      jobsLast24h: Object.fromEntries(jobs.map((j) => [j.status, Number(j.n)])),
      plans: Object.values(PLANS).map((p) => ({ id: p.id, name: p.name })),
    })
  })

  // ── Users ───────────────────────────────────────────────────────────────

  app.get('/users', async (c) => {
    const q = z.string().trim().max(254).parse(c.req.query('q') ?? '').toLowerCase()
    const limit = z.coerce.number().int().min(1).max(100).catch(50).parse(c.req.query('limit'))
    const offset = z.coerce.number().int().min(0).catch(0).parse(c.req.query('offset'))
    const like = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
    const where = q ? "WHERE email LIKE ? ESCAPE '\\' OR pi_username LIKE ? ESCAPE '\\'" : ''
    const params = q ? [like, like.replace(/^%@/, '%')] : []
    const rows = await db.all<UserRow>(
      `SELECT id, email, created_at, email_verified_at, suspended_at, suspended_reason, pi_username FROM users ${where} ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`,
      ...params,
    )
    const total = Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM users ${where}`, ...params))?.n ?? 0)
    return c.json({ total, users: rows.map(userView) })
  })

  app.get('/users/:id', async (c) => {
    const user = await userOr404(c.req.param('id'))
    const workspaces = await Promise.all(
      (await workspacesOf(db, user.id)).map(async (w) => ({ ...w, plan: effectivePlan(await subscriptionFor(db, w.id)) })),
    )
    const jobs = await db.all('SELECT id, workspace_id, mode, status, error, prompt, created_at, finished_at FROM jobs WHERE workspace_id IN (SELECT workspace_id FROM members WHERE user_id = ?) ORDER BY created_at DESC LIMIT 10', user.id)
    return c.json({ ...userView(user), workspaces, recentJobs: jobs.map(jobView) })
  })

  app.post('/users/:id/suspend', async (c) => {
    const user = await userOr404(c.req.param('id'))
    const { reason } = z.object({ reason: z.string().trim().min(3).max(500) }).parse(c.var.body)
    await suspendUser(db, user.id, reason)
    await audit(db, c, 'user.suspend', user.id, { email: user.email, reason })
    return c.json(userView(await userOr404(user.id)))
  })

  app.post('/users/:id/unsuspend', async (c) => {
    const user = await userOr404(c.req.param('id'))
    await unsuspendUser(db, user.id)
    await audit(db, c, 'user.unsuspend', user.id, { email: user.email })
    return c.json(userView(await userOr404(user.id)))
  })

  app.post('/users/:id/resend-verification', async (c) => {
    const user = await userOr404(c.req.param('id'))
    if (user.email_verified_at) throw new HTTPException(409, { message: 'That email address is already confirmed.' })
    const site = (process.env.PUBLIC_URL || '').replace(/\/$/, '')
    if (!site) throw new HTTPException(409, { message: 'PUBLIC_URL is not set on the app, so the link would have no address.' })
    const token = await createVerificationLink(db, user.id)
    await mailer.send(user.email, templates.verifyEmail({ url: `${site}/app/verify?token=${token}` }))
    await audit(db, c, 'user.resend_verification', user.id, { email: user.email })
    return c.json({ sent: true })
  })

  // Deleting an account follows the same rules as when its owner does it (server/account-deletion.ts).
  const refusedAs409 = (error: unknown): never => {
    throw error instanceof AccountError ? new HTTPException(409, { message: error.message }) : error
  }

  app.get('/users/:id/deletion', async (c) => {
    const user = await userOr404(c.req.param('id'))
    try {
      return c.json({ allowed: true, ...(await deletionPlan(db, user.id)) })
    } catch (error) {
      if (error instanceof AccountError) return c.json({ allowed: false, reason: error.message })
      throw error
    }
  })

  app.post('/users/:id/delete', async (c) => {
    const user = await userOr404(c.req.param('id'))
    const { reason } = z.object({ reason: z.string().trim().min(3).max(500) }).parse(c.var.body)
    const removed = await deleteAccount(db, user.id).catch(refusedAs409)
    await audit(db, c, 'user.delete', user.id, { email: user.email, reason, workspaces: removed.workspaces, left: removed.leaves })
    return c.json({ deleted: true, ...removed })
  })

  // ── Reviews ─────────────────────────────────────────────────────────────

  app.get('/reviews', async (c) => {
    const status = z.enum(REVIEW_STATUSES).nullable().catch(null).parse(c.req.query('status') ?? null)
    const limit = z.coerce.number().int().min(1).max(100).catch(50).parse(c.req.query('limit'))
    const offset = z.coerce.number().int().min(0).catch(0).parse(c.req.query('offset'))
    return c.json(await reviewsForAdmin(db, status, limit, offset))
  })

  // ── Pi payments ─────────────────────────────────────────────────────────

  const PaymentId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, 'That is not a Pi payment id.')

  app.get('/payments', async (c) => {
    const status = z.enum(['approved', 'completed', 'cancelled']).nullable().catch(null).parse(c.req.query('status') ?? null)
    const limit = z.coerce.number().int().min(1).max(100).catch(50).parse(c.req.query('limit'))
    const offset = z.coerce.number().int().min(0).catch(0).parse(c.req.query('offset'))
    return c.json(await paymentsForAdmin(db, status, limit, offset))
  })

  // Pi's own record decides: a payment that was sent is completed and its plan granted; one that
  // never was is cancelled. Works for a payment id we never recorded too (pasted from a support message).
  app.post('/payments/:id/settle', async (c) => {
    const id = PaymentId.parse(c.req.param('id'))
    const { outcome, userId } = await settlePayment(db, pi, id).catch((error) => {
      if (error instanceof HTTPException) throw error
      throw new HTTPException(502, { message: `Pi did not settle it: ${error instanceof Error ? error.message : String(error)}` })
    })
    await audit(db, c, 'payment.settle', userId, { payment: id, outcome })
    return c.json({ outcome })
  })
  // ── Lesson library ──────────────────────────────────────────────────────

  app.get('/library', async (c) => {
    const status = z.enum(['visible', 'hidden', 'reported']).nullable().catch(null).parse(c.req.query('status') ?? null)
    const limit = z.coerce.number().int().min(1).max(100).catch(50).parse(c.req.query('limit'))
    const offset = z.coerce.number().int().min(0).catch(0).parse(c.req.query('offset'))
    return c.json(await libraryForAdmin(db, status, limit, offset))
  })

  for (const [path, hide] of [['hide', true], ['show', false]] as const) {
    app.post(`/library/:id/${path}`, async (c) => {
      const id = Id.parse(c.req.param('id'))
      const { userId } = await moderateLesson(db, id, hide, c.var.actor)
      await audit(db, c, `library.${path}`, userId, { lesson: id })
      return c.json({ id, hidden: hide })
    })
  }

  // ── Privacy policy and terms ────────────────────────────────────────────

  const Kind = z.enum(LEGAL_KINDS)

  app.get('/legal', async (c) => c.json(await legalOverview(db)))

  app.put('/legal/settings', async (c) => {
    const settings = LegalSettingsInput.parse(await c.req.json())
    await saveLegalSettings(db, settings)
    await audit(db, c, 'legal.settings', null, settings)
    return c.json(settings)
  })

  // As saved, with {{operator}} and {{contact}} left in; a language not saved yet starts from English.
  app.get('/legal/:kind/:lang', async (c) => c.json(await legalDocument(db, Kind.parse(c.req.param('kind')), Lang.parse(c.req.param('lang')), true)))

  app.put('/legal/:kind/:lang', async (c) => {
    const [kind, lang] = [Kind.parse(c.req.param('kind')), Lang.parse(c.req.param('lang'))]
    const saved = await saveLegalDocument(db, kind, lang, LegalInput.parse(await c.req.json()), c.var.actor)
    await audit(db, c, 'legal.save', null, { kind, lang, title: saved.title })
    return c.json(saved)
  })

  app.delete('/legal/:kind/:lang', async (c) => {
    const [kind, lang] = [Kind.parse(c.req.param('kind')), Lang.parse(c.req.param('lang'))]
    if (!(await deleteLegalDocument(db, kind, lang))) throw new HTTPException(409, { message: 'There is nothing saved in that language.' })
    await audit(db, c, 'legal.delete', null, { kind, lang })
    return c.body(null, 204)
  })

  for (const [path, status] of [['publish', 'published'], ['hide', 'hidden']] as const) {
    app.post(`/reviews/:id/${path}`, async (c) => {
      const review = await moderateReview(db, Id.parse(c.req.param('id')), status, c.var.actor)
      if (!review) throw new HTTPException(404, { message: 'No such review.' })
      await audit(db, c, `review.${path}`, review.userId, { email: review.email, rating: review.rating })
      return c.json(review)
    })
  }

  // ── Workspaces and plans ────────────────────────────────────────────────

  const workspaceView = async (id: string) => {
    const workspace = await workspaceOr404(id)
    const members = await db.all<{ id: string; email: string; role: string }>(
      "SELECT u.id, COALESCE('@' || u.pi_username || ' (Pi)', u.email) AS email, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? ORDER BY m.role DESC, u.email",
      workspace.id,
    )
    const subscription = await subscriptionFor(db, workspace.id)
    const lessons = (await store.listProjects(workspace.id).catch(() => [])).length
    const jobs = await db.all('SELECT id, workspace_id, mode, status, error, prompt, created_at, finished_at FROM jobs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 10', workspace.id)
    return {
      id: workspace.id,
      name: workspace.name,
      createdAt: workspace.created_at,
      members,
      lessons,
      billing: await billing.summary(workspace.id),
      subscription: subscription && {
        provider: subscription.provider,
        invoiced: subscription.provider === MANUAL_PROVIDER,
        plan: subscription.plan,
        status: subscription.status,
        seats: subscription.seats,
        currentPeriodEnd: subscription.currentPeriodEnd,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      },
      recentJobs: jobs.map(jobView),
    }
  }

  app.get('/workspaces/:id', async (c) => c.json(await workspaceView(c.req.param('id'))))

  app.post('/workspaces/:id/plan', async (c) => {
    const workspace = await workspaceOr404(c.req.param('id'))
    const change = PlanChange.parse(c.var.body)
    const current = await subscriptionFor(db, workspace.id)
    const paidOnline = current && current.provider !== MANUAL_PROVIDER && effectivePlan(current) !== 'free'
    if (paidOnline && !change.replacePaid) {
      throw new HTTPException(409, { message: 'This workspace pays through the payment service. Cancel that subscription first, or confirm replacing it.' })
    }
    const until = new Date()
    until.setMonth(until.getMonth() + change.months)
    await setManualPlan(db, workspace.id, change.plan, change.seats ?? null, until)
    if (change.name) await db.run('UPDATE workspaces SET name = ? WHERE id = ?', change.name, workspace.id)
    await audit(db, c, 'workspace.set_plan', workspace.id, { name: change.name ?? workspace.name, ...change, until: until.toISOString(), previous: current ? { provider: current.provider, plan: current.plan, status: current.status } : null })
    return c.json(await workspaceView(workspace.id))
  })

  app.post('/workspaces/:id/plan/extend', async (c) => {
    const workspace = await workspaceOr404(c.req.param('id'))
    const { months } = z.object({ months: z.number().int().min(1).max(36) }).parse(c.var.body)
    const until = await extendManualPlan(db, workspace.id, months).catch((error: Error) => {
      throw new HTTPException(409, { message: error.message })
    })
    await audit(db, c, 'workspace.extend_plan', workspace.id, { name: workspace.name, months, until: until.toISOString() })
    return c.json(await workspaceView(workspace.id))
  })

  app.post('/workspaces/:id/plan/end', async (c) => {
    const workspace = await workspaceOr404(c.req.param('id'))
    await endManualPlan(db, workspace.id).catch((error: Error) => {
      throw new HTTPException(409, { message: error.message })
    })
    await audit(db, c, 'workspace.end_plan', workspace.id, { name: workspace.name })
    return c.json(await workspaceView(workspace.id))
  })

  // ── System health ───────────────────────────────────────────────────────

  app.get('/health', async (c) => {
    const day = new Date(Date.now() - 86_400_000).toISOString()
    const failed = await db.all('SELECT id, workspace_id, mode, status, error, prompt, created_at, finished_at FROM jobs WHERE status = ? AND created_at > ? ORDER BY created_at DESC LIMIT 50', 'failed', day)
    const running = await db.all('SELECT id, workspace_id, mode, status, error, prompt, created_at, finished_at FROM jobs WHERE status = ? ORDER BY created_at DESC LIMIT 50', 'running')
    const exports = await db.all<{ kind: string; status: string; n: number }>('SELECT kind, status, COUNT(*) AS n FROM exports WHERE created_at > ? GROUP BY kind, status', day)
    const failedExports = await db.all<{ id: string; workspace_id: string; kind: string; error: string | null; created_at: string }>(
      'SELECT id, workspace_id, kind, error, created_at FROM exports WHERE status = ? AND created_at > ? ORDER BY created_at DESC LIMIT 20',
      'failed',
      day,
    )
    const models = await Promise.all(
      [...providers.values()].map(async (provider) => {
        const info = await describeProvider(provider, 'included')
        return { id: info.id, label: info.label, kind: info.kind, ok: !info.error, models: info.models.length, error: info.error ?? null }
      }),
    )
    return c.json({
      startedAt: STARTED.toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      node: process.version,
      database: db.dialect,
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      email: process.env.SMTP_HOST ? 'smtp' : 'outbox (not delivered)',
      billing: billing.provider.constructor.name.replace(/BillingProvider$|Provider$/, '') || 'unknown',
      providers: models,
      jobs: { running: running.map(jobView), failedLast24h: failed.map(jobView) },
      exportsLast24h: exports.map((e) => ({ kind: e.kind, status: e.status, count: Number(e.n) })),
      failedExports: failedExports.map((e) => ({ id: e.id, workspaceId: e.workspace_id, kind: e.kind, error: e.error, createdAt: e.created_at })),
    })
  })

  // ── Audit log ───────────────────────────────────────────────────────────

  app.get('/audit', async (c) => {
    const limit = z.coerce.number().int().min(1).max(500).catch(100).parse(c.req.query('limit'))
    const target = c.req.query('target')
    const rows = await db.all<{ id: number; at: string; actor: string; action: string; target: string | null; details: string | null; ip: string | null }>(
      `SELECT * FROM admin_audit ${target ? 'WHERE target = ?' : ''} ORDER BY id DESC LIMIT ${limit}`,
      ...(target ? [Id.parse(target)] : []),
    )
    return c.json(rows.map((r) => ({ ...r, id: Number(r.id), details: r.details ? JSON.parse(r.details) : {} })))
  })

  return app
}

interface JobRow {
  id: string
  workspace_id: string
  mode: string
  status: string
  error: string | null
  prompt: string
  created_at: string
  finished_at: string | null
}

function jobView(row: unknown) {
  const j = row as JobRow
  return {
    id: j.id,
    workspaceId: j.workspace_id,
    mode: j.mode,
    status: j.status,
    error: j.error,
    prompt: j.prompt.length > 160 ? `${j.prompt.slice(0, 157)}…` : j.prompt,
    createdAt: j.created_at,
    finishedAt: j.finished_at,
  }
}
