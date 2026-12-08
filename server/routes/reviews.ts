import { Hono } from 'hono'
import { deleteReview, publishedReviews, reviewOf, ReviewInput, saveReview } from '../reviews'
import { requireAccount, type AppEnv, type Deps } from './context'

/** Reviews: the published ones for anyone, and the signed-in person's own. */
export function reviewRoutes({ db }: Deps) {
  const app = new Hono<AppEnv>()
  const signedIn = requireAccount(db)

  app.get('/', async (c) => {
    c.header('cache-control', 'public, max-age=300')
    return c.json(await publishedReviews(db))
  })

  app.get('/mine', signedIn, async (c) => c.json(await reviewOf(db, c.var.account.userId)))

  app.put('/mine', signedIn, async (c) => c.json(await saveReview(db, c.var.account, ReviewInput.parse(await c.req.json()))))

  app.delete('/mine', signedIn, async (c) => {
    await deleteReview(db, c.var.account.userId)
    return c.body(null, 204)
  })

  return app
}
