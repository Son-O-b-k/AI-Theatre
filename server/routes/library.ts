import { Hono, type Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { z } from 'zod'
import { accountForSession } from '../accounts'
import {
  browse,
  BrowseInput,
  libraryLesson,
  listingFor,
  publishLesson,
  PublishInput,
  reportLesson,
  ReportInput,
  setLike,
  unpublishLesson,
} from '../library'
import { requireAccount, SESSION_COOKIE, type AppEnv, type Deps } from './context'

/** The public lesson library: browsing for anyone; publishing, likes and reports when signed in. */
export function libraryRoutes({ db }: Deps) {
  const app = new Hono<AppEnv>()
  const signedIn = requireAccount(db)
  // Who is browsing, if anyone: their likes show as theirs.
  const viewer = async (c: Context) => {
    const token = getCookie(c, SESSION_COOKIE)
    return token ? ((await accountForSession(db, token))?.userId ?? null) : null
  }
  const ShareId = z.string().regex(/^[\w-]{1,64}$/)

  app.get('/', async (c) => c.json(await browse(db, BrowseInput.parse(c.req.query()), await viewer(c))))

  // The maker's view of one of their lessons: published or not.
  app.get('/mine', signedIn, async (c) => {
    const projectId = z.string().regex(/^[\w-]{1,64}$/).parse(c.req.query('projectId'))
    return c.json(await listingFor(db, c.var.account.workspaceId, projectId))
  })

  app.post('/', signedIn, async (c) => c.json(await publishLesson(db, c.var.account, PublishInput.parse(await c.req.json()))))

  app.delete('/:id', signedIn, async (c) => {
    await unpublishLesson(db, c.var.account.workspaceId, ShareId.parse(c.req.param('id')))
    return c.body(null, 204)
  })

  app.get('/:id', async (c) => c.json(await libraryLesson(db, ShareId.parse(c.req.param('id')), await viewer(c))))

  app.put('/:id/like', signedIn, async (c) => c.json(await setLike(db, c.var.account.userId, ShareId.parse(c.req.param('id')), true)))
  app.delete('/:id/like', signedIn, async (c) => c.json(await setLike(db, c.var.account.userId, ShareId.parse(c.req.param('id')), false)))

  app.post('/:id/report', signedIn, async (c) =>
    c.json(await reportLesson(db, c.var.account.userId, ShareId.parse(c.req.param('id')), ReportInput.parse(await c.req.json().catch(() => ({}))).reason)),
  )

  return app
}
