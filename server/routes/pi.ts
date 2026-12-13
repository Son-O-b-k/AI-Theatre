import { Hono } from 'hono'
import { testLimits } from '../billing/testLimits'
import { z } from 'zod'
import type { PiConfig } from '../../shared/protocol'
import { approvePayment, completePayment, resumePayment } from '../pi/payments'
import { emailLoginEnabled } from './auth'
import { requireAccount, requireOwner, type AppEnv, type Deps } from './context'

const PaymentId = z.object({ paymentId: z.string().min(1).max(200) })

/** Pi payments: the Pi SDK's callbacks in the browser call these (server/pi/payments.ts). */
export function piRoutes({ db, billing, pi }: Deps) {
  const app = new Hono<AppEnv>()
  const signedIn = requireAccount(db)

  app.get('/config', (c) => c.json<PiConfig>({ sandbox: process.env.PI_SANDBOX === 'true', emailLogin: emailLoginEnabled(), testLimits: testLimits() }))

  app.post('/payments/approve', signedIn, requireOwner, async (c) => {
    await approvePayment(db, pi, c.var.account, PaymentId.parse(await c.req.json()).paymentId)
    return c.body(null, 204)
  })

  app.post('/payments/complete', signedIn, async (c) => {
    const { paymentId, txid } = PaymentId.extend({ txid: z.string().min(1).max(200) }).parse(await c.req.json())
    await completePayment(db, pi, c.var.account, paymentId, txid)
    return c.json(await billing.summary(c.var.account.workspaceId))
  })

  // A payment the Pi SDK found unfinished: finished if it was sent, cancelled if not.
  app.post('/payments/resume', signedIn, async (c) => {
    const outcome = await resumePayment(db, pi, c.var.account, PaymentId.parse(await c.req.json()).paymentId)
    return c.json({ outcome, billing: await billing.summary(c.var.account.workspaceId) })
  })

  return app
}
