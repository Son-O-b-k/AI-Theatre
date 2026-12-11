// The privacy policy and terms of service. Admins edit them from the dashboard, in as many languages
// as they like; until they save one, the English text in content/legal is shown. The documents are
// written in a small, safe subset of Markdown (headings, paragraphs, lists, bold, links), and may
// name {{operator}} and {{contact}}: site settings kept once and filled into every language.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { LegalDocument, LegalKind, LegalSettings } from '../shared/protocol'
import { now, type Db } from './db'

export const LEGAL_KINDS = ['privacy', 'terms'] as const satisfies readonly LegalKind[]
export const DEFAULT_LANG = 'en'

/** A language tag such as "en", "fr" or "pt-BR". */
export const Lang = z
  .string()
  .trim()
  .regex(/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/, 'Use a language code such as en, fr or pt-BR.')
  .transform((tag) => tag.replace(/-(\w+)$/, (_, region: string) => `-${region.length === 2 ? region.toUpperCase() : region}`))

export const LegalInput = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(60_000),
})

export const LegalSettingsInput = z.object({
  operator: z.string().trim().max(120),
  contact: z.union([z.literal(''), z.string().trim().email('That is not an email address.').max(200)]),
})

interface Row {
  kind: LegalKind
  lang: string
  title: string
  body: string
  updated_at: string
  updated_by: string | null
}

/** The shipped English text: "# Title" on the first line, the body after it. */
function shipped(kind: LegalKind): { title: string; body: string } {
  const text = readFileSync(join(process.cwd(), 'content', 'legal', `${kind}.en.md`), 'utf8').trim()
  const [first, ...rest] = text.split('\n')
  return { title: first!.replace(/^#\s*/, ''), body: rest.join('\n').trim() }
}

export async function legalSettings(db: Db): Promise<LegalSettings> {
  const rows = await db.all<{ key: string; value: string }>("SELECT key, value FROM site_settings WHERE key IN ('operator', 'contact')")
  const value = (key: string) => rows.find((row) => row.key === key)?.value ?? ''
  return { operator: value('operator'), contact: value('contact') }
}

export async function saveLegalSettings(db: Db, settings: LegalSettings): Promise<void> {
  const at = now()
  await db.transaction(async (tx) => {
    for (const [key, value] of Object.entries(settings)) {
      await tx.run('INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', key, value, at)
    }
  })
}

/** The languages a document has been saved in; English is always offered (shipped or saved). */
async function languagesOf(db: Db, kind: LegalKind): Promise<string[]> {
  const rows = await db.all<{ lang: string }>('SELECT lang FROM legal_documents WHERE kind = ? ORDER BY lang', kind)
  return [...new Set([DEFAULT_LANG, ...rows.map((row) => row.lang)])]
}

/**
 * A document as people read it, in the language asked for if there is one ("pt-BR", then "pt"),
 * otherwise English. Raw is the text as saved, with {{operator}} and {{contact}} left in, for editing.
 */
export async function legalDocument(db: Db, kind: LegalKind, wanted = DEFAULT_LANG, raw = false): Promise<LegalDocument> {
  const candidates = [...new Set([wanted, wanted.split('-')[0]!, DEFAULT_LANG])]
  let row: Row | undefined
  for (const lang of candidates) {
    row = await db.get<Row>('SELECT * FROM legal_documents WHERE kind = ? AND lang = ?', kind, lang)
    if (row) break
  }
  const { title, body } = row ?? shipped(kind)
  const settings = await legalSettings(db)
  const fill = (text: string) =>
    raw
      ? text
      : text
          .replaceAll('{{operator}}', settings.operator || 'the team behind AI Theatre')
          .replaceAll('{{contact}}', settings.contact || 'the contact address shown in the app')
  return {
    kind,
    lang: row?.lang ?? DEFAULT_LANG,
    title: fill(title),
    body: fill(body),
    updatedAt: row?.updated_at ?? null,
    updatedBy: raw ? (row?.updated_by ?? null) : null,
    saved: Boolean(row),
    languages: await languagesOf(db, kind),
  }
}

/** Saves one language of a document (a new translation, or a change to one). */
export async function saveLegalDocument(db: Db, kind: LegalKind, lang: string, input: z.infer<typeof LegalInput>, admin: string): Promise<LegalDocument> {
  await db.run(
    `INSERT INTO legal_documents (kind, lang, title, body, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (kind, lang) DO UPDATE SET title = excluded.title, body = excluded.body, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    kind, lang, input.title, input.body, now(), admin,
  )
  return legalDocument(db, kind, lang, true)
}

/** Removes a translation; for English, goes back to the shipped text. Returns whether there was one. */
export async function deleteLegalDocument(db: Db, kind: LegalKind, lang: string): Promise<boolean> {
  return (await db.run('DELETE FROM legal_documents WHERE kind = ? AND lang = ?', kind, lang)) > 0
}

/** Every document and language, for the dashboard's list. */
export async function legalOverview(db: Db) {
  const rows = await db.all<Row>('SELECT kind, lang, title, updated_at, updated_by FROM legal_documents ORDER BY kind, lang')
  return {
    settings: await legalSettings(db),
    documents: LEGAL_KINDS.map((kind) => ({
      kind,
      languages: [
        ...(rows.some((row) => row.kind === kind && row.lang === DEFAULT_LANG) ? [] : [{ lang: DEFAULT_LANG, title: shipped(kind).title, updatedAt: null, updatedBy: null, saved: false }]),
        ...rows.filter((row) => row.kind === kind).map((row) => ({ lang: row.lang, title: row.title, updatedAt: row.updated_at, updatedBy: row.updated_by, saved: true })),
      ].sort((a, b) => a.lang.localeCompare(b.lang)),
    })),
  }
}
