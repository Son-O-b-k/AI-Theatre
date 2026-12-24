// Answers to the questions at the end of chapters (src/scene/schema.ts, Question), given on a shared
// link, and the counts a teacher sees for each question. Only which choice was picked is kept: whether
// it was right is worked out from the question as it is now, so fixing a question's answer fixes its
// count. A learner is a random id their browser keeps; nothing else about them is stored.

import { HTTPException } from 'hono/http-exception'
import type { QuestionResult } from '../shared/protocol'
import type { Output, Project } from '../src/project'
import type { Billing } from './billing/service'
import { now, type Db } from './db'
import { liveShare } from './shares'
import * as store from './store'

export interface Answer {
  chapterId: string
  questionId: string
  choice: number
  learner: string
}

/** Records a learner's first answer to a question of a shared lesson; later ones don't change it. */
export async function recordAnswer(db: Db, billing: Billing, shareId: string, answer: Answer): Promise<void> {
  const share = await liveShare(db, billing, shareId)
  const project = (await store.readProject(share.workspace_id, share.project_id)) as Project | null
  const question = project?.outputs.find((o: Output) => o.id === answer.chapterId)?.scene.quiz?.find((q) => q.id === answer.questionId)
  if (!question || answer.choice >= question.choices.length) throw new HTTPException(404, { message: 'That question is no longer in the lesson.' })
  await db.run(
    `INSERT INTO quiz_answers (workspace_id, project_id, chapter_id, question_id, learner, choice, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    share.workspace_id, share.project_id, answer.chapterId, answer.questionId, answer.learner, answer.choice, now(),
  )
}

/** How many learners picked each choice of each question of a lesson. */
export async function lessonResults(db: Db, workspaceId: string, projectId: string): Promise<QuestionResult[]> {
  const rows = await db.all<{ chapter_id: string; question_id: string; choice: number; count: number }>(
    `SELECT chapter_id, question_id, choice, COUNT(*) AS count FROM quiz_answers
     WHERE workspace_id = ? AND project_id = ? GROUP BY chapter_id, question_id, choice`,
    workspaceId, projectId,
  )
  const results = new Map<string, QuestionResult>()
  for (const row of rows) {
    const key = `${row.chapter_id}/${row.question_id}`
    const result = results.get(key) ?? { chapterId: row.chapter_id, questionId: row.question_id, answered: 0, picks: [] }
    const count = Number(row.count)
    result.answered += count
    result.picks[row.choice] = (result.picks[row.choice] ?? 0) + count
    results.set(key, result)
  }
  // Choices nobody picked are 0, not holes.
  return [...results.values()].map((r) => ({ ...r, picks: Array.from({ length: r.picks.length }, (_, i) => r.picks[i] ?? 0) }))
}

/** A lesson that is deleted takes its answers with it. */
export async function forgetLesson(db: Db, workspaceId: string, projectId: string): Promise<void> {
  await db.run('DELETE FROM quiz_answers WHERE workspace_id = ? AND project_id = ?', workspaceId, projectId)
}
