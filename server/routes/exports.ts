import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import type { Exports } from '../exports'
import { sign, signedBy } from '../secrets'
import { requireAccount, type AppEnv, type Deps } from './context'

/** How long a download link works: long enough to open it in another browser, short enough not to leak. */
const LINK_MINUTES = 10

async function sendFile(c: Context, exports: Exports, workspaceId: string, id: string) {
  const { path, name } = await exports.file(workspaceId, id)
  c.header('content-type', name.endsWith('.mp4') ? 'video/mp4' : 'application/zip')
  c.header('content-length', String((await stat(path)).size))
  c.header('content-disposition', `attachment; filename="${name}"`)
  return c.body(Readable.toWeb(createReadStream(path)) as ReadableStream)
}

export function exportRoutes({ db }: Deps, exports: Exports) {
  const app = new Hono<AppEnv>()
  app.use(requireAccount(db))

  app.post('/', async (c) => {
    const { projectId, kind, captions } = z
      .object({ projectId: z.string().regex(/^[\w-]{1,64}$/), kind: z.enum(['mp4', 'scorm']), captions: z.boolean().default(true) })
      .parse(await c.req.json())
    return c.json(await exports.start(c.var.account, projectId, kind, captions))
  })

  // The lesson's latest export of a kind (or null), and the one running in the workspace (or null).
  app.get('/latest', async (c) => {
    const { projectId, kind } = z
      .object({ projectId: z.string().regex(/^[\w-]{1,64}$/), kind: z.enum(['mp4', 'scorm']) })
      .parse(c.req.query())
    return c.json(await exports.latest(c.var.account.workspaceId, projectId, kind))
  })

  app.get('/active', (c) => c.json(exports.active(c.var.account.workspaceId)))

  app.get('/:id', async (c) => c.json(await exports.status(c.var.account.workspaceId, c.req.param('id'))))

  app.get('/:id/file', (c) => sendFile(c, exports, c.var.account.workspaceId, c.req.param('id')))

  // A link to the file that works for a few minutes without signing in. Pi Browser cannot save
  // files, so there the app opens this in the phone's own browser, which has no session.
  app.post('/:id/link', async (c) => {
    const id = c.req.param('id')
    const workspace = c.var.account.workspaceId
    await exports.file(workspace, id) // 404 unless it is this workspace's and ready
    const expires = Math.floor(Date.now() / 1000) + LINK_MINUTES * 60
    const query = new URLSearchParams({ w: workspace, e: String(expires), s: sign(`export:${id}:${workspace}:${expires}`) })
    return c.json({ url: `/api/download/${encodeURIComponent(id)}?${query}` })
  })

  return app
}

/** Where the links from POST /api/exports/:id/link lead; mounted at /api/download. */
export function downloadRoutes(exports: Exports) {
  const app = new Hono()
  app.get('/:id', (c) => {
    const id = c.req.param('id')
    const { w, e, s } = c.req.query()
    if (!w || !e || !s || !signedBy(`export:${id}:${w}:${e}`, s)) return c.json({ error: 'This download link is not valid.' }, 403)
    if (Number(e) < Date.now() / 1000) return c.json({ error: 'This download link has expired. Tap Download in the app again.' }, 410)
    return sendFile(c, exports, w, id)
  })
  return app
}
