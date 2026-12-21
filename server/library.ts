// The public lesson library. A maker publishes a lesson through its share link (creating one if
// needed) with a topic and the name to show; it is listed straight away. Anyone can browse it;
// signed-in people like lessons and report them. Reports from REPORTS_TO_HIDE different people hide
// a lesson until an admin shows or keeps it hidden. A lesson leaves the library when its maker
// unpublishes it, stops its link, deletes it, or deletes their account.

import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { DEFAULT_LANGUAGE } from '../shared/languages'
import { LIBRARY_TOPIC_IDS, REPORTS_TO_HIDE, type LibraryLesson, type LibraryListing, type LibraryPage, type LibraryTopic } from '../shared/library'
import { lessonFormat, type Output, type Project } from '../src/project'
import { SCENE_VERSION } from '../src/scene/schema'
import type { Account } from './accounts'
import { now, type Db, type Param } from './db'
import { shareProject } from './shares'
import * as store from './store'

export const PublishInput = z.object({
  projectId: z.string().regex(/^[\w-]{1,64}$/),
  topic: z.enum(LIBRARY_TOPIC_IDS as [LibraryTopic, ...LibraryTopic[]]),
  author: z.string().trim().max(40, 'Keep the name under 40 characters.').default(''),
})

export const BrowseInput = z.object({
  topic: z.enum(LIBRARY_TOPIC_IDS as [LibraryTopic, ...LibraryTopic[]]).optional().catch(undefined),
  q: z.string().trim().max(80).optional().catch(undefined),
  sort: z.enum(['popular', 'new']).catch('popular'),
  offset: z.coerce.number().int().min(0).max(10_000).catch(0),
})

export const PAGE_SIZE = 24
const ANONYMOUS = 'An AI Theatre maker'

interface Row {
  share_id: string
  title: string
  topic: LibraryTopic
  author: string
  language: string
  format: LibraryLesson['format']
  chapters: number | string
  published_at: string
  likes: number | string
  liked: number | string
}

const LIKES = '(SELECT COUNT(*) FROM library_likes k WHERE k.share_id = l.share_id)'

/** Publishes the lesson (or updates its topic and name), through its share link. */
export async function publishLesson(db: Db, account: Account, input: z.infer<typeof PublishInput>): Promise<LibraryListing> {
  const project = (await store.readProject(account.workspaceId, input.projectId)) as Project | null
  if (!project) throw new HTTPException(404, { message: 'Lesson not found' })
  const chapters = project.outputs.filter((o: Output) => o.scene.version === SCENE_VERSION).length
  if (chapters === 0) throw new HTTPException(400, { message: 'This lesson has no chapters yet.' })
  const share = await shareProject(db, account, input.projectId)
  const existing = await db.get<{ hidden_by: string | null }>('SELECT hidden_by FROM library_lessons WHERE share_id = ?', share.id)
  if (existing?.hidden_by && existing.hidden_by !== 'reports') throw new HTTPException(403, { message: 'This lesson was taken out of the library by an admin.' })
  await db.run(
    `INSERT INTO library_lessons (share_id, workspace_id, project_id, user_id, title, topic, author, language, format, chapters, published_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (share_id) DO UPDATE SET title = excluded.title, topic = excluded.topic, author = excluded.author,
       language = excluded.language, format = excluded.format, chapters = excluded.chapters`,
    share.id, account.workspaceId, input.projectId, account.userId, project.name.slice(0, 200), input.topic, input.author,
    project.language ?? DEFAULT_LANGUAGE, lessonFormat(project), chapters, now(),
  )
  return (await listingFor(db, account.workspaceId, input.projectId))!
}

export async function listingFor(db: Db, workspaceId: string, projectId: string): Promise<LibraryListing | null> {
  const row = await db.get<{ share_id: string; topic: LibraryTopic; author: string; hidden_at: string | null }>(
    'SELECT share_id, topic, author, hidden_at FROM library_lessons WHERE workspace_id = ? AND project_id = ?',
    workspaceId,
    projectId,
  )
  return row ? { id: row.share_id, topic: row.topic, author: row.author, hidden: row.hidden_at !== null } : null
}

/** Takes lessons out of the library, with their likes and reports. */
async function remove(db: Db, where: string, ...args: Param[]): Promise<void> {
  const ids = (await db.all<{ share_id: string }>(`SELECT share_id FROM library_lessons WHERE ${where}`, ...args)).map((r) => r.share_id)
  for (const id of ids) {
    for (const table of ['library_likes', 'library_reports', 'library_lessons']) await db.run(`DELETE FROM ${table} WHERE share_id = ?`, id)
  }
}

export const unpublishLesson = (db: Db, workspaceId: string, shareId: string) => remove(db, 'share_id = ? AND workspace_id = ?', shareId, workspaceId)
/** When a share link is stopped or its lesson deleted. */
export const unpublishShare = (db: Db, shareId: string) => remove(db, 'share_id = ?', shareId)
export const unpublishProject = (db: Db, workspaceId: string, projectId: string) => remove(db, 'workspace_id = ? AND project_id = ?', workspaceId, projectId)
/** Before an account goes (server/account-deletion.ts): what they published, liked and reported. */
export async function forgetUser(db: Db, userId: string, workspaceIds: string[]): Promise<void> {
  await remove(db, 'user_id = ?', userId)
  for (const id of workspaceIds) await remove(db, 'workspace_id = ?', id)
  await db.run('DELETE FROM library_likes WHERE user_id = ?', userId)
  await db.run('DELETE FROM library_reports WHERE user_id = ?', userId)
}

const toLesson = (r: Row): LibraryLesson => ({
  id: r.share_id,
  title: r.title,
  topic: r.topic,
  author: r.author || ANONYMOUS,
  language: r.language,
  format: r.format,
  chapters: Number(r.chapters),
  likes: Number(r.likes),
  likedByMe: Number(r.liked) > 0,
  publishedAt: r.published_at,
})

const SELECT = (viewer: string | null) => `
  SELECT l.share_id, l.title, l.topic, l.author, l.language, l.format, l.chapters, l.published_at, ${LIKES} AS likes,
    ${viewer ? '(SELECT COUNT(*) FROM library_likes m WHERE m.share_id = l.share_id AND m.user_id = ?)' : '0'} AS liked
  FROM library_lessons l`

/** A page of visible lessons, most liked or newest first, optionally of a topic or matching words. */
export async function browse(db: Db, input: z.infer<typeof BrowseInput>, viewerId: string | null): Promise<LibraryPage> {
  const where = ['l.hidden_at IS NULL']
  const args: Param[] = []
  if (input.topic) (where.push('l.topic = ?'), args.push(input.topic))
  if (input.q) {
    where.push("(LOWER(l.title) LIKE ? ESCAPE '\\' OR LOWER(l.author) LIKE ? ESCAPE '\\')")
    const pattern = `%${input.q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    args.push(pattern, pattern)
  }
  const filter = where.join(' AND ')
  const total = await db.get<{ n: number | string }>(`SELECT COUNT(*) AS n FROM library_lessons l WHERE ${filter}`, ...args)
  const order = input.sort === 'new' ? 'l.published_at DESC' : `likes DESC, l.published_at DESC`
  const rows = await db.all<Row>(
    `${SELECT(viewerId)} WHERE ${filter} ORDER BY ${order} LIMIT ${PAGE_SIZE} OFFSET ${input.offset}`,
    ...(viewerId ? [viewerId] : []),
    ...args,
  )
  return { total: Number(total?.n ?? 0), lessons: rows.map(toLesson) }
}

/** One lesson's library entry (for its share page), or null when it is not listed. */
export async function libraryLesson(db: Db, shareId: string, viewerId: string | null): Promise<LibraryLesson | null> {
  const row = await db.get<Row>(`${SELECT(viewerId)} WHERE l.share_id = ? AND l.hidden_at IS NULL`, ...(viewerId ? [viewerId] : []), shareId)
  return row ? toLesson(row) : null
}

async function visible(db: Db, shareId: string): Promise<void> {
  if (!(await db.get('SELECT 1 AS ok FROM library_lessons WHERE share_id = ? AND hidden_at IS NULL', shareId))) {
    throw new HTTPException(404, { message: 'This lesson is not in the library.' })
  }
}

export async function setLike(db: Db, userId: string, shareId: string, liked: boolean): Promise<LibraryLesson> {
  await visible(db, shareId)
  if (liked) await db.run('INSERT INTO library_likes (share_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', shareId, userId, now())
  else await db.run('DELETE FROM library_likes WHERE share_id = ? AND user_id = ?', shareId, userId)
  return (await libraryLesson(db, shareId, userId))!
}

export const ReportInput = z.object({ reason: z.string().trim().max(500).default('') })

/** One report per person; enough of them hide the lesson until an admin decides. */
export async function reportLesson(db: Db, userId: string, shareId: string, reason: string): Promise<{ hidden: boolean }> {
  await visible(db, shareId)
  const owner = await db.get<{ user_id: string }>('SELECT user_id FROM library_lessons WHERE share_id = ?', shareId)
  if (owner?.user_id === userId) throw new HTTPException(400, { message: 'You can unpublish your own lesson instead.' })
  await db.run('INSERT INTO library_reports (share_id, user_id, reason, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', shareId, userId, reason, now())
  const count = await db.get<{ n: number | string }>('SELECT COUNT(*) AS n FROM library_reports WHERE share_id = ?', shareId)
  if (Number(count?.n) < REPORTS_TO_HIDE) return { hidden: false }
  await db.run("UPDATE library_lessons SET hidden_at = ?, hidden_by = 'reports' WHERE share_id = ? AND hidden_at IS NULL", now(), shareId)
  return { hidden: true }
}

// ---- Admins (server/admin/api.ts) ----

export type LibraryStatus = 'visible' | 'hidden' | 'reported'

export interface AdminLibraryLesson extends LibraryLesson {
  userId: string
  workspaceId: string
  reports: number
  /** Why it is hidden: 'reports', or the admin who hid it; null while visible. */
  hiddenBy: string | null
  reasons: string[]
}

export async function libraryForAdmin(db: Db, status: LibraryStatus | null, limit: number, offset: number) {
  const REPORTS = '(SELECT COUNT(*) FROM library_reports r WHERE r.share_id = l.share_id)'
  const filters: Record<LibraryStatus, string> = { visible: 'l.hidden_at IS NULL', hidden: 'l.hidden_at IS NOT NULL', reported: `${REPORTS} > 0` }
  const counts = {} as Record<LibraryStatus, number>
  for (const key of Object.keys(filters) as LibraryStatus[]) {
    counts[key] = Number((await db.get<{ n: number | string }>(`SELECT COUNT(*) AS n FROM library_lessons l WHERE ${filters[key]}`))?.n ?? 0)
  }
  const rows = await db.all<Row & { user_id: string; workspace_id: string; reports: number | string; hidden_by: string | null }>(
    `SELECT l.share_id, l.title, l.topic, l.author, l.language, l.format, l.chapters, l.published_at, l.user_id, l.workspace_id, l.hidden_by,
       ${LIKES} AS likes, 0 AS liked, ${REPORTS} AS reports
     FROM library_lessons l ${status ? `WHERE ${filters[status]}` : ''}
     ORDER BY ${status === 'reported' ? 'reports DESC, ' : ''}l.published_at DESC LIMIT ${limit} OFFSET ${offset}`,
  )
  const lessons: AdminLibraryLesson[] = []
  for (const r of rows) {
    const reasons = (await db.all<{ reason: string }>("SELECT reason FROM library_reports WHERE share_id = ? AND reason <> '' ORDER BY created_at DESC LIMIT 5", r.share_id)).map((x) => x.reason)
    lessons.push({ ...toLesson(r), userId: r.user_id, workspaceId: r.workspace_id, reports: Number(r.reports), hiddenBy: r.hidden_by, reasons })
  }
  return { total: status ? counts[status] : counts.visible + counts.hidden, counts, lessons }
}

/** An admin hides a lesson, or shows it again (which also clears its reports). */
export async function moderateLesson(db: Db, shareId: string, hide: boolean, admin: string): Promise<{ userId: string }> {
  const row = await db.get<{ user_id: string }>('SELECT user_id FROM library_lessons WHERE share_id = ?', shareId)
  if (!row) throw new HTTPException(404, { message: 'No such lesson in the library.' })
  if (hide) await db.run('UPDATE library_lessons SET hidden_at = ?, hidden_by = ? WHERE share_id = ?', now(), admin, shareId)
  else {
    await db.run('UPDATE library_lessons SET hidden_at = NULL, hidden_by = NULL WHERE share_id = ?', shareId)
    await db.run('DELETE FROM library_reports WHERE share_id = ?', shareId)
  }
  return { userId: row.user_id }
}
