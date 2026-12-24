// Run with `npm test`. Questions at the end of chapters: the AI writes them, learners answer them on a
// shared link, and the teacher sees how many picked each choice.

import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { newOutput, reviseOutput, type Project } from '../src/project'
import { applyOp, emptyScene, finalizeScene, sceneToLines } from '../src/scene/scene'
import { parseOp, type Scene } from '../src/scene/schema'
import { signUp, type Account } from './accounts'
import { deleteAccount } from './account-deletion'
import { Billing } from './billing/service'
import { DevBillingProvider } from './billing/providers/dev'
import type { Db } from './db'
import { forgetLesson, lessonResults, recordAnswer } from './quiz'
import { shareProject } from './shares'
import * as store from './store'
import { freshDb } from './test-db'

const QUESTION = { op: 'question', ask: 'Where does light come from?', choices: ['The moon', 'The sun', 'The sea'], answer: 1, why: 'The sun makes its own light.' }

function written(lines: object[]): Scene {
  let scene = emptyScene()
  for (const line of lines) scene = applyOp(scene, parseOp(line), () => {})
  return finalizeScene(scene)
}

const lines = (...questions: object[]) => [
  { op: 'board', title: 'Light', layout: 'row' },
  { op: 'el', id: 'a', kind: 'box', label: 'Sun', color: 'amber' },
  { op: 'beat', say: 'Light comes from the sun.', do: [{ show: ['a'] }] },
  ...questions,
]

describe('questions at the end of chapters', () => {
  test('the AI writes at most two, each with an id; a wrong answer index is skipped', () => {
    const warnings: string[] = []
    let scene = emptyScene()
    for (const line of lines(QUESTION, { ...QUESTION, ask: 'What is a sunbeam?' }, { ...QUESTION, ask: 'One too many?' }, { ...QUESTION, ask: 'Bad', answer: 5 })) {
      try {
        scene = applyOp(scene, parseOp(line), (w) => warnings.push(w))
      } catch (error) {
        warnings.push(String(error))
      }
    }
    assert.deepEqual(scene.quiz?.map((q) => [q.id, q.ask, q.answer]), [['q1', 'Where does light come from?', 1], ['q2', 'What is a sunbeam?', 1]])
    assert.equal(warnings.length, 2, 'the third question and the impossible answer are reported')
    assert.match(sceneToLines(finalizeScene(scene)), /"op":"question","ask":"Where does light come from\?"/, 'the AI sees them when revising')
  })

  test('a rewritten chapter keeps the ids of questions asked the same way, and never reuses one', () => {
    const before = newOutput('Light', written(lines(QUESTION, { ...QUESTION, ask: 'Old question' })), { prompt: '', provider: 'p', model: 'm', at: '' })
    const after = reviseOutput(before, written(lines({ ...QUESTION, ask: 'A new one' }, QUESTION)), { prompt: '', provider: 'p', model: 'm', at: '' })
    assert.deepEqual(after.scene.quiz?.map((q) => [q.id, q.ask]), [['q3', 'A new one'], ['q1', 'Where does light come from?']])
    const none = reviseOutput(before, written(lines()), { prompt: '', provider: 'p', model: 'm', at: '' })
    assert.equal(none.scene.quiz?.length, 2, 'a rewrite without questions keeps the ones it had')
  })

  describe('answers', () => {
    let db: Db
    let billing: Billing
    let maker: Account
    let shareId: string
    const chapterId = 'c1'

    beforeEach(async () => {
      process.env.DATA_DIR = await mkdtemp(join(tmpdir(), 'quiz-'))
      db = await freshDb()
      billing = new Billing(db, new DevBillingProvider())
      maker = await signUp(db, 'maker@example.com', 'maker password')
      const output = { ...newOutput('Light', written(lines(QUESTION)), { prompt: '', provider: 'p', model: 'm', at: '' }), id: chapterId }
      const project: Project = { id: 'p1', name: 'Light', createdAt: '', updatedAt: '', outputs: [output] }
      await store.writeProject(maker.workspaceId, 'p1', project)
      shareId = (await shareProject(db, maker, 'p1')).id
    })
    afterEach(() => db.close())

    const answer = (learner: string, choice: number) => recordAnswer(db, billing, shareId, { chapterId, questionId: 'q1', choice, learner })

    test('each learner counts once, and the teacher sees how many picked each choice', async () => {
      await answer('learner-one', 0)
      await answer('learner-one', 1) // changing their mind later doesn't count
      await answer('learner-two', 1)
      await answer('learner-three', 0)
      assert.deepEqual(await lessonResults(db, maker.workspaceId, 'p1'), [{ chapterId, questionId: 'q1', answered: 3, picks: [2, 1] }])
    })

    test('answers to a question or choice that is not in the lesson are refused', async () => {
      await assert.rejects(recordAnswer(db, billing, shareId, { chapterId, questionId: 'q9', choice: 0, learner: 'learner-one' }), /no longer in the lesson/)
      await assert.rejects(answer('learner-one', 3), /no longer in the lesson/)
      await assert.rejects(recordAnswer(db, billing, 'not-a-share', { chapterId, questionId: 'q1', choice: 0, learner: 'learner-one' }), /no longer shared/)
    })

    test('deleting the lesson, or the account, deletes its answers', async () => {
      await answer('learner-one', 1)
      await forgetLesson(db, maker.workspaceId, 'p1')
      assert.deepEqual(await lessonResults(db, maker.workspaceId, 'p1'), [])
      await answer('learner-one', 1)
      await deleteAccount(db, maker.userId)
      assert.equal(Number((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM quiz_answers'))!.n), 0)
    })
  })
})
