import { readFile } from 'node:fs/promises'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { defaultModelFromEnv } from '../config'
import { questionMessages, inLanguage } from '../../src/ai/prompts'
import { writeQuestions } from '../../src/ai/generate'
import { describeDefault, describeProvider, resolveDefault } from '../providers'
import { explainProviderError } from '../providers/errors'
import { hasFeature, planFor, requireFeature } from '../features'
import {
  addWorkspaceProvider,
  changeWorkspaceProvider,
  checkWorkspaceProvider,
  listWorkspaceProviders,
  removeWorkspaceProvider,
  savedProviderModels,
  workspaceProviders,
  WorkspaceProviderChangeSchema,
  WorkspaceProviderSchema,
} from '../workspace-providers'
import * as speech from '../speech'
import { requireAccount, requireOwner, type AppEnv, type Deps } from './context'

const SpeechRequestSchema = z.object({ text: z.string().min(1).max(2000), voice: z.string(), speed: z.number().min(0.7).max(1.3).optional() })

/** The configured AI providers, and the voice. Lessons are written by jobs (./jobs.ts), which meter the model. */
export function aiRoutes({ db, billing, providers }: Deps) {
  const app = new Hono<AppEnv>()
  const signedIn = requireAccount(db)

  // "AI Theatre" (the server's default, without saying which model runs it), then the workspace's own
  // keys, listed live so a key's new models appear without editing anything. The server's other
  // providers are not offered: which model the plan uses is ours to choose.
  app.get('/providers', signedIn, async (c) => {
    const { workspaceId } = c.var.account
    const ownAllowed = await hasFeature(billing, workspaceId, 'ownProviders')
    const [fallback, own] = await Promise.all([
      describeDefault(providers, defaultModelFromEnv()),
      ownAllowed ? workspaceProviders(db, workspaceId).then((list) => Promise.all(list.map((p) => describeProvider(p, 'own')))) : [],
    ])
    return c.json([fallback, ...own])
  })

  // Questions for a chapter made before chapters came with them, written by AI Theatre's model from
  // its narration. A small job: it uses part of a lesson credit, by what the model actually wrote.
  app.post('/questions', signedIn, async (c) => {
    const { title, narration, language } = z
      .object({ title: z.string().max(200), narration: z.array(z.string().max(1000)).min(1).max(60), language: z.string().max(40) })
      .parse(await c.req.json())
    const { workspaceId } = c.var.account
    if (!(await billing.entitlements(workspaceId)).canGenerate) {
      throw new HTTPException(402, { message: 'Your lesson credits for this month are used up. They start again on the 1st, or upgrade for more.' })
    }
    const fallback = await resolveDefault(providers, defaultModelFromEnv())
    if (!fallback) throw new HTTPException(404, { message: 'No AI model is set up on the server yet.' })
    let characters = 0
    const complete = async function* (system: string, messages: { role: 'user' | 'assistant'; content: string }[], signal: AbortSignal) {
      characters += system.length + messages.reduce((sum, m) => sum + m.content.length, 0)
      try {
        for await (const text of fallback.provider.stream({ model: fallback.model, system, messages }, signal)) {
          characters += text.length
          yield text
        }
      } finally {
        await billing.recordUsage(workspaceId, 'chat', Math.ceil(characters / 4))
      }
    }
    try {
      const signal = AbortSignal.timeout(90_000)
      return c.json(await writeQuestions(complete, inLanguage(questionMessages(title, narration), language), signal))
    } catch (error) {
      throw new HTTPException(502, { message: explainProviderError(error, { own: false, label: fallback.provider.label, kind: fallback.provider.kind, model: fallback.model }) })
    }
  })

  // Tries a key before it is saved, and returns the models it can use.
  app.post('/workspace-providers/check', signedIn, requireOwner, requireFeature(billing, 'ownProviders', 'Your own AI provider'), async (c) =>
    c.json({ models: await checkWorkspaceProvider(WorkspaceProviderSchema.parse(await c.req.json())) }),
  )

  app.get('/workspace-providers', signedIn, async (c) => c.json(await listWorkspaceProviders(db, c.var.account.workspaceId)))

  app.post('/workspace-providers', signedIn, requireOwner, requireFeature(billing, 'ownProviders', 'Your own AI provider'), async (c) =>
    c.json(await addWorkspaceProvider(db, c.var.account.workspaceId, WorkspaceProviderSchema.parse(await c.req.json()))),
  )

  // Every model the saved key can use, for choosing which to offer; the key is never sent back.
  app.get('/workspace-providers/:id/models', signedIn, requireOwner, async (c) =>
    c.json({ models: await savedProviderModels(db, c.var.account.workspaceId, c.req.param('id')) }),
  )

  app.patch('/workspace-providers/:id', signedIn, requireOwner, async (c) =>
    c.json(await changeWorkspaceProvider(db, c.var.account.workspaceId, c.req.param('id'), WorkspaceProviderChangeSchema.parse(await c.req.json()))),
  )

  app.delete('/workspace-providers/:id', signedIn, requireOwner, async (c) => {
    await removeWorkspaceProvider(db, c.var.account.workspaceId, c.req.param('id'))
    return c.body(null, 204)
  })

  app.get('/speech/voices', (c) => c.json(speech.voices()))

  app.post('/speech', signedIn, async (c) => {
    const { text, voice, speed } = SpeechRequestSchema.parse(await c.req.json())
    if (speech.isPremium(voice) && !(await hasFeature(billing, c.var.account.workspaceId, 'premiumVoices'))) {
      throw new HTTPException(402, { message: `Premium voices are part of the ${planFor('premiumVoices')!.name} plan.` })
    }
    return c.json(await speech.speak(text, voice, speed))
  })

  // Clips are named by the hash of their voice and text: unguessable, and they never change.
  app.get('/speech/:name', async (c) => {
    const data = await readFile(speech.clipFile(c.req.param('name'))).catch(() => null)
    if (!data) throw new HTTPException(404, { message: 'Clip not found' })
    c.header('cache-control', 'public, max-age=31536000, immutable')
    c.header('content-type', 'audio/wav')
    return c.body(new Uint8Array(data))
  })

  return app
}
