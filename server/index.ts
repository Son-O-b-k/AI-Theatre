import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { csrf } from 'hono/csrf'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { ZodError } from 'zod'
import { AccountError } from './accounts'
import { JobError } from './lessons/jobs'
import { loadBillingProvider } from './billing/providers'
import { DevBillingProvider } from './billing/providers/dev'
import { Billing, BillingError } from './billing/service'
import { sweepClipsDaily } from './clips'
import { loadProviderConfigs } from './config'
import { openDb } from './db'
import { createMailer } from './email'
import { Exports } from './exports'
import { Jobs } from './lessons/jobs'
import { createProvider } from './providers'
import { adminApiConfig, adminApiPath, adminRoutes } from './admin/api'
import { accountRoutes } from './routes/account'
import { aiRoutes } from './routes/ai'
import { authRoutes } from './routes/auth'
import { billingRoutes } from './routes/billing'
import { downloadRoutes, exportRoutes } from './routes/exports'
import { libraryRoutes } from './routes/library'
import { brandRoutes } from './routes/brand'
import { jobRoutes } from './routes/jobs'
import type { Deps } from './routes/context'
import { projectRoutes } from './routes/projects'
import { reviewRoutes } from './routes/reviews'
import { legalRoutes } from './routes/legal'
import { shareRoutes } from './routes/shares'
import { sourceRoutes } from './routes/sources'
import { imageRoutes } from './routes/images'
import { teamRoutes } from './routes/team'
import { piApi } from './pi/api'
import { piRoutes } from './routes/pi'
import { preloadVoices } from './speech'

// Settings (database, payment and AI keys) can live in .env; see .env.example.
if (existsSync('.env')) process.loadEnvFile('.env')

const PORT = Number(process.env.PORT || 8787)

const db = await openDb()
const billing = new Billing(db, await loadBillingProvider())
// The dev provider "sends" its webhooks straight to the billing core.
if (billing.provider instanceof DevBillingProvider) billing.provider.deliver = (body, headers) => billing.handleWebhook(body, headers)
const providers = new Map((await loadProviderConfigs()).map((config) => [config.id, createProvider(config)]))
const deps: Deps = { db, billing, providers, mailer: createMailer(), pi: piApi() }
const jobs = new Jobs(db, billing, providers)
await jobs.recover()
const exports = new Exports(db, billing)
await exports.recover()
sweepClipsDaily(db)

const app = new Hono()
// The session cookie is cross-site, because Pi Browser shows the app in a frame on Pi's page
// (routes/auth.ts). So a form on another site could send it: refuse form posts from anywhere but
// this site. Other requests from another site need the browser's permission, which is never given.
app.use('/api/*', csrf({ origin: (origin, c) => URL.canParse(origin) && new URL(origin).host === c.req.header('host') }))
// For load balancers and the container's health check: the server is up and answering.
app.get('/healthz', (c) => c.text('ok'))
// Pi Developer Portal domain check: the key it shows, served as a plain text file.
app.get('/validation-key.txt', (c) => {
  const key = process.env.PI_VALIDATION_KEY?.trim()
  return key ? c.text(key) : c.text('Not found', 404)
})
app.route('/api/auth', authRoutes(deps))
app.route('/api/pi', piRoutes(deps))
app.route('/api/account', accountRoutes(deps))
app.route('/api/reviews', reviewRoutes(deps))
app.route('/api/legal', legalRoutes(deps))
app.route('/api/billing', billingRoutes(deps))
app.route('/api/team', teamRoutes(deps))
app.route('/api/brand', brandRoutes(deps))
app.route('/api/shares', shareRoutes(deps))
app.route('/api/library', libraryRoutes(deps))
app.route('/api/jobs', jobRoutes(deps, jobs))
app.route('/api/sources', sourceRoutes(deps))
app.route('/api/images', imageRoutes(deps))
app.route('/api/exports', exportRoutes(deps, exports))
app.route('/api/download', downloadRoutes(exports))
app.route('/api/projects', projectRoutes(deps))
// Only the admin dashboard's server can use this, with signed requests (server/admin/api.ts).
app.route(adminApiPath(), adminRoutes(deps, adminApiConfig()))
app.route('/api', aiRoutes(deps))
// An API path that does not exist: always this answer (the admin API refuses the same way).
app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

if (process.env.NODE_ENV === 'production') {
  // The landing page's voice clips: Hono has no type for AAC audio, and Safari will not play a clip
  // served as plain bytes. They are named by their content, so they never change.
  app.use('/landing/*', async (c, next) => {
    await next()
    if (c.res.status >= 400) return
    if (c.req.path.endsWith('.m4a')) c.res.headers.set('Content-Type', 'audio/mp4')
    c.res.headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  })
  // The page is checked with the server every time, so a deploy reaches people on their next visit
  // (Pi Browser otherwise keeps an old page, with old code, for hours). The code it loads is named
  // by its content, so that can be kept for good.
  app.use('*', async (c, next) => {
    await next()
    if (c.res.status >= 400 || c.req.path.startsWith('/api/')) return
    if (c.res.headers.get('Content-Type')?.startsWith('text/html')) c.res.headers.set('Cache-Control', 'no-cache')
    else if (c.req.path.startsWith('/assets/')) c.res.headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  })
  app.use('/*', serveStatic({ root: './dist' }))
  // The page decides between the landing page and the app from the path.
  app.get('*', serveStatic({ path: './dist/index.html' }))
}

app.onError((error, c) => {
  if (error instanceof HTTPException) return c.json({ error: error.message }, error.status)
  if (error instanceof BillingError) return c.json({ error: error.message }, error.status)
  if (error instanceof AccountError) return c.json({ error: error.message }, 400)
  if (error instanceof JobError) return c.json({ error: error.message }, error.status)
  if (error instanceof ZodError) return c.json({ error: error.issues.map((issue) => issue.message).join(' ') }, 400)
  console.error(error)
  return c.json({ error: error instanceof Error ? error.message : String(error) }, 500)
})

// Hono's faster global Response breaks the voice model's downloads (server/speech.ts), so keep Node's own.
const server = serve({ fetch: app.fetch, port: PORT, overrideGlobalObjects: false }, () => console.log(`API listening on http://localhost:${PORT}`))
// In production the voice model loads straight away, so the first narration does not wait for it.
if (process.env.NODE_ENV === 'production' && process.env.PRELOAD_VOICES !== 'false') preloadVoices()

// Said plainly: an uncaught error here would be printed with a megabyte of the voice library's
// source (phonemizer installs a global error handler), burying the message.
server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(
    error.code === 'EADDRINUSE'
      ? `Port ${PORT} is already in use, probably by another copy of AI Theatre. Stop it, or set PORT in .env.`
      : `The API could not start: ${error.message}`,
  )
  process.exit(1)
})
