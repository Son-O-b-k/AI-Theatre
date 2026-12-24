import { jsonrepair } from 'jsonrepair'
import { LESSON_RULES } from '../../content/lesson-rules'
import { z } from 'zod'
import type { ChatMessage } from '../../shared/protocol'
import { applyOp, emptyScene, finalizeScene } from '../scene/scene'
import { describeError, parseOp, type Question, type Scene } from '../scene/schema'
import { PLAN_SYSTEM, QUESTIONS_SYSTEM, SCENE_SYSTEM, type Chapter } from './prompts'

/** Streams a model's answer as text deltas. The server meters each call (server/lessons/jobs.ts). */
export type Complete = (system: string, messages: ChatMessage[], signal: AbortSignal) => AsyncIterable<string>

type Line = { ok: true; value: unknown } | { ok: false; line: string; error: string }

/** Turns streamed text into parsed JSON lines as soon as each line is complete. */
async function* jsonLines(chunks: AsyncIterable<string>): AsyncGenerator<Line> {
  let buffer = ''
  const parse = (raw: string): Line | null => {
    const line = raw.trim()
    if (!line || line.startsWith('```')) return null
    try {
      return { ok: true, value: JSON.parse(line) }
    } catch {
      // Models often slip on JSON syntax (trailing commas, unquoted keys, a missing brace).
      try {
        return { ok: true, value: JSON.parse(jsonrepair(line)) }
      } catch {
        return { ok: false, line, error: 'not valid JSON' }
      }
    }
  }

  for await (const chunk of chunks) {
    buffer += chunk
    let newline: number
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const result = parse(buffer.slice(0, newline))
      buffer = buffer.slice(newline + 1)
      if (result) yield result
    }
  }
  const last = parse(buffer)
  if (last) yield last
}

export interface SceneResult {
  scene: Scene
  /** Parts of the model's answer that could not be used. */
  warnings: string[]
}

/** Streams a scene, reporting every intermediate state so the stage can render it live. */
export async function generateScene(
  complete: Complete,
  messages: ChatMessage[],
  signal: AbortSignal,
  onProgress: (scene: Scene) => void,
): Promise<SceneResult> {
  let scene = emptyScene()
  const warnings: string[] = []
  const warn = (message: string) => warnings.push(message)

  for await (const line of jsonLines(complete(SCENE_SYSTEM, messages, signal))) {
    if (!line.ok) {
      warn(`${line.error}: ${line.line.slice(0, 80)}`)
      continue
    }
    try {
      scene = applyOp(scene, parseOp(line.value), warn)
      onProgress(scene)
    } catch (error) {
      warn(describeError(error))
    }
  }

  if (scene.elements.length === 0) throw new Error('The model did not produce any elements.')
  return { scene: finalizeScene(scene, warn), warnings }
}

const ChapterSchema = z.object({ op: z.literal('chapter'), title: z.string().min(1), goal: z.string().min(1) })

/** The chapter outline, cut at LESSON_RULES.chapters.max however many the model writes. */
export async function planLesson(complete: Complete, messages: ChatMessage[], signal: AbortSignal): Promise<Chapter[]> {
  const chapters: Chapter[] = []
  for await (const line of jsonLines(complete(PLAN_SYSTEM, messages, signal))) {
    const parsed = line.ok ? ChapterSchema.safeParse(line.value) : null
    if (parsed?.success) chapters.push({ title: parsed.data.title, goal: parsed.data.goal })
    if (chapters.length === LESSON_RULES.chapters.max) break // stops reading, and so stops the model
  }
  if (chapters.length === 0) throw new Error('The model did not produce a lesson outline.')
  return chapters
}

/** Questions for an existing chapter, from its narration; lines that can't be used are skipped. */
export async function writeQuestions(complete: Complete, messages: ChatMessage[], signal: AbortSignal): Promise<Question[]> {
  let scene = emptyScene()
  for await (const line of jsonLines(complete(QUESTIONS_SYSTEM, messages, signal))) {
    if (!line.ok) continue
    try {
      const op = parseOp(line.value)
      if (op.op === 'question') scene = applyOp(scene, op, () => {})
    } catch {
      // A question it got wrong (say, an answer that isn't a choice) is left out.
    }
  }
  if (!scene.quiz?.length) throw new Error('The AI did not write any questions. Try again.')
  return scene.quiz
}
