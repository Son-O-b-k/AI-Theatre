import { Hono } from 'hono'
import { deleteCookie } from 'hono/cookie'
import { z } from 'zod'
import { AccountError } from '../accounts'
import { confirmationFor, confirmDeletion, deleteAccount, deletionPlan } from '../account-deletion'
import { requireAccount, SESSION_COOKIE, type AppEnv, type Deps } from './context'

/** The signed-in person's own account: what deleting it would remove, and deleting it. */
export function accountRoutes({ db }: Deps) {
  const app = new Hono<AppEnv>()
  const signedIn = requireAccount(db)

  // Asked before showing the button: what would go, how to confirm, or why it cannot happen yet.
  app.get('/deletion', signedIn, async (c) => {
    const confirmation = await confirmationFor(db, c.var.account)
    try {
      return c.json({ allowed: true as const, ...confirmation, ...(await deletionPlan(db, c.var.account.userId)) })
    } catch (error) {
      if (error instanceof AccountError) return c.json({ allowed: false as const, ...confirmation, reason: error.message })
      throw error
    }
  })

  app.delete('/', signedIn, async (c) => {
    const confirmation = z.object({ password: z.string().max(200).optional(), text: z.string().max(254).optional() }).parse(await c.req.json())
    await confirmDeletion(db, c.var.account, confirmation)
    await deleteAccount(db, c.var.account.userId)
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return c.body(null, 204)
  })

  return app
}
