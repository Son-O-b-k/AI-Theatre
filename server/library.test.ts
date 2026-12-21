// Run with `npm test`. The public lesson library: publishing, browsing, likes, reports, and admins.

import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { newOutput, type Project } from '../src/project'
import { emptyScene, finalizeScene, applyOp } from '../src/scene/scene'
import { parseOp } from '../src/scene/schema'
import { signUp, type Account } from './accounts'
import { deleteAccount } from './account-deletion'
import type { Db } from './db'
import { browse, BrowseInput, libraryForAdmin, libraryLesson, listingFor, moderateLesson, publishLesson, reportLesson, setLike, unpublishLesson, unpublishProject } from './library'
import { shareFor } from './shares'
import * as store from './store'
import { freshDb } from './test-db'

function chapter() {
  let scene = emptyScene()
  for (const line of [
    { op: 'board', title: 'Light', layout: 'row' },
    { op: 'el', id: 'a', kind: 'box', label: 'Sun', color: 'amber' },
    { op: 'beat', say: 'Light comes from the sun.', do: [{ show: ['a'] }] },
  ]) scene = applyOp(scene, parseOp(line), () => {})
  return newOutput('Light', finalizeScene(scene), { prompt: 'secret prompt', provider: 'p', model: 'm', at: '' })
}

const all = (q: Record<string, string> = {}) => BrowseInput.parse(q)

describe('lesson library', () => {
  let db: Db
  let maker: Account
  let viewer: Account
  let other: Account

  const lesson = async (account: Account, id: string, name: string, chapters = 1) => {
    const project: Project = { id, name, createdAt: '', updatedAt: '', outputs: Array.from({ length: chapters }, chapter) }
    await store.writeProject(account.workspaceId, id, project)
  }

  beforeEach(async () => {
    process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'library-'))
    db = await freshDb()
    maker = await signUp(db, 'maker@example.com', 'maker password')
    viewer = await signUp(db, 'viewer@example.com', 'viewer password')
    other = await signUp(db, 'other@example.com', 'other password')
    await lesson(maker, 'p1', 'Why the sky is blue', 2)
    await lesson(maker, 'p2', 'Fractions made easy')
  })
  afterEach(() => db.close())

  test('a published lesson is listed straight away, through its share link, never with its prompts', async () => {
    const listed = await publishLesson(db, maker, { projectId: 'p1', topic: 'science', author: 'Ms Ada' })
    assert.equal(listed.id, (await shareFor(db, maker.workspaceId, 'p1'))!.id, 'it uses the lesson’s share link')
    const page = await browse(db, all(), null)
    assert.equal(page.total, 1)
    assert.deepEqual(
      [page.lessons[0]!.title, page.lessons[0]!.topic, page.lessons[0]!.author, page.lessons[0]!.chapters, page.lessons[0]!.likes],
      ['Why the sky is blue', 'science', 'Ms Ada', 2, 0],
    )
    assert.ok(!JSON.stringify(page).includes('secret prompt'))

    await publishLesson(db, maker, { projectId: 'p1', topic: 'other', author: '' })
    assert.equal((await browse(db, all(), null)).total, 1, 'publishing again updates it')
    assert.equal((await browse(db, all(), null)).lessons[0]!.author, 'An AI Theatre maker', 'no name given')
    await store.writeProject(maker.workspaceId, 'empty', { id: 'empty', name: 'Empty', createdAt: '', updatedAt: '', outputs: [] })
    await assert.rejects(publishLesson(db, maker, { projectId: 'empty', topic: 'other', author: '' }), /no chapters/)
    await assert.rejects(publishLesson(db, viewer, { projectId: 'p1', topic: 'other', author: '' }), /not found/, 'only from your own lessons')
  })

  test('browsing by topic, by words, newest first or most liked first; likes are one per person', async () => {
    const sky = await publishLesson(db, maker, { projectId: 'p1', topic: 'science', author: 'Ada' })
    await new Promise((r) => setTimeout(r, 5))
    const fractions = await publishLesson(db, maker, { projectId: 'p2', topic: 'math', author: 'Ada' })

    assert.deepEqual((await browse(db, all({ topic: 'math' }), null)).lessons.map((l) => l.title), ['Fractions made easy'])
    assert.deepEqual((await browse(db, all({ q: 'SKY' }), null)).lessons.map((l) => l.title), ['Why the sky is blue'])
    assert.deepEqual((await browse(db, all({ q: '100%_' }), null)).lessons, [], 'search words are taken literally')
    assert.deepEqual((await browse(db, all({ sort: 'new' }), null)).lessons.map((l) => l.id), [fractions.id, sky.id])

    await setLike(db, viewer.userId, sky.id, true)
    await setLike(db, viewer.userId, sky.id, true)
    await setLike(db, other.userId, sky.id, true)
    const popular = await browse(db, all(), viewer.userId)
    assert.deepEqual(popular.lessons.map((l) => [l.id, l.likes, l.likedByMe]), [[sky.id, 2, true], [fractions.id, 0, false]])
    assert.equal((await setLike(db, viewer.userId, sky.id, false)).likes, 1)
    assert.equal((await libraryLesson(db, sky.id, other.userId))!.likedByMe, true)
    assert.equal(await libraryLesson(db, 'nope', null), null)
  })

  test('reports from three people hide a lesson until an admin shows it again; an admin can hide one too', async () => {
    const { id } = await publishLesson(db, maker, { projectId: 'p1', topic: 'science', author: '' })
    await assert.rejects(reportLesson(db, maker.userId, id, ''), /unpublish your own/)
    const third = await signUp(db, 'third@example.com', 'third password')
    assert.deepEqual(await reportLesson(db, viewer.userId, id, 'Wrong facts'), { hidden: false })
    assert.deepEqual(await reportLesson(db, viewer.userId, id, 'again'), { hidden: false }, 'one report per person')
    assert.deepEqual(await reportLesson(db, other.userId, id, ''), { hidden: false })
    assert.deepEqual(await reportLesson(db, third.userId, id, 'Rude'), { hidden: true })
    assert.equal((await browse(db, all(), null)).total, 0)
    await assert.rejects(setLike(db, viewer.userId, id, true), /not in the library/)

    const reported = await libraryForAdmin(db, 'reported', 50, 0)
    assert.deepEqual(reported.counts, { visible: 0, hidden: 1, reported: 1 })
    assert.deepEqual([reported.lessons[0]!.reports, reported.lessons[0]!.hiddenBy, reported.lessons[0]!.reasons.sort()], [3, 'reports', ['Rude', 'Wrong facts']])
    assert.equal((await listingFor(db, maker.workspaceId, 'p1'))!.hidden, true, 'the maker sees it is hidden')

    await moderateLesson(db, id, false, 'ops@example.com')
    assert.equal((await browse(db, all(), null)).total, 1)
    assert.equal((await libraryForAdmin(db, 'reported', 50, 0)).total, 0, 'showing it clears its reports')

    await moderateLesson(db, id, true, 'ops@example.com')
    assert.equal((await browse(db, all(), null)).total, 0)
    await assert.rejects(publishLesson(db, maker, { projectId: 'p1', topic: 'science', author: '' }), /taken out of the library by an admin/)
  })

  test('a lesson leaves the library when unpublished, when its link stops, when it is deleted, or with its account', async () => {
    const a = await publishLesson(db, maker, { projectId: 'p1', topic: 'science', author: '' })
    await setLike(db, viewer.userId, a.id, true)
    await unpublishLesson(db, viewer.workspaceId, a.id)
    assert.equal((await browse(db, all(), null)).total, 1, 'not by someone else')
    await unpublishLesson(db, maker.workspaceId, a.id)
    assert.equal((await browse(db, all(), null)).total, 0)
    assert.ok(await shareFor(db, maker.workspaceId, 'p1'), 'the share link itself stays')

    const b = await publishLesson(db, maker, { projectId: 'p1', topic: 'science', author: '' })
    assert.equal((await libraryLesson(db, b.id, viewer.userId))!.likes, 0, 'likes went with it')
    await unpublishProject(db, maker.workspaceId, 'p1')
    assert.equal((await browse(db, all(), null)).total, 0)

    await publishLesson(db, maker, { projectId: 'p2', topic: 'math', author: '' })
    const mine = await lesson(viewer, 'v1', 'Viewer lesson').then(() => publishLesson(db, viewer, { projectId: 'v1', topic: 'other', author: '' }))
    await setLike(db, maker.userId, mine.id, true)
    await deleteAccount(db, maker.userId)
    const left = await browse(db, all(), viewer.userId)
    assert.deepEqual(left.lessons.map((l) => [l.title, l.likes]), [['Viewer lesson', 0]], 'their lessons and likes are gone')
  })
})
