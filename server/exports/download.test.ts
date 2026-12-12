import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { HTTPException } from 'hono/http-exception'
import type { Exports } from './index'
import { downloadRoutes } from '../routes/exports'
import { sign } from '../secrets'

// A finished video for workspace w1; anything else is not found, as Exports.file answers.
const path = join(mkdtempSync(join(tmpdir(), 'download-')), 'video.mp4')
writeFileSync(path, 'mp4 bytes')
const exports = {
  file: async (workspace: string, id: string) => {
    if (workspace !== 'w1' || id !== 'x1') throw new HTTPException(404, { message: 'Export not found' })
    return { path, name: 'lesson.mp4' }
  },
} as unknown as Exports
const app = downloadRoutes(exports)

const link = (id: string, w: string, expires: number, signedFor = `export:${id}:${w}:${expires}`) =>
  `/${id}?${new URLSearchParams({ w, e: String(expires), s: sign(signedFor) })}`

test('a download link works without signing in, only for its own file and only until it expires', async () => {
  const soon = Math.floor(Date.now() / 1000) + 600
  const ok = await app.request(link('x1', 'w1', soon))
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('content-disposition'), 'attachment; filename="lesson.mp4"')
  assert.equal(await ok.text(), 'mp4 bytes')

  assert.equal((await app.request(`/x1?w=w1&e=${soon}&s=forged`)).status, 403, 'a made-up signature')
  assert.equal((await app.request(link('x1', 'w2', soon, `export:x1:w1:${soon}`))).status, 403, 'another workspace')
  assert.equal((await app.request(link('x1', 'w1', soon + 999, `export:x1:w1:${soon}`))).status, 403, 'a later expiry')
  assert.equal((await app.request('/x1')).status, 403, 'no signature at all')
  assert.equal((await app.request(link('x1', 'w1', soon - 1200))).status, 410, 'expired')
})
