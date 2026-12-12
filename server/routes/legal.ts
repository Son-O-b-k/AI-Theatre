import { Hono } from 'hono'
import { z } from 'zod'
import { DEFAULT_LANG, Lang, LEGAL_KINDS, legalDocument, legalSettings } from '../legal'
import type { AppEnv, Deps } from './context'

/** The privacy policy and terms, for anyone: /api/legal/privacy?lang=fr */
export function legalRoutes({ db }: Deps) {
  const app = new Hono<AppEnv>()

  // Where people write for help: the contact address the admins set (empty when none is set).
  app.get('/contact', async (c) => {
    c.header('cache-control', 'public, max-age=300')
    return c.json({ email: (await legalSettings(db)).contact })
  })

  app.get('/:kind', async (c) => {
    const kind = z.enum(LEGAL_KINDS).safeParse(c.req.param('kind'))
    if (!kind.success) return c.json({ error: 'Not found' }, 404)
    const lang = Lang.catch(DEFAULT_LANG).parse(c.req.query('lang') ?? DEFAULT_LANG)
    c.header('cache-control', 'public, max-age=300')
    return c.json(await legalDocument(db, kind.data, lang))
  })

  return app
}
