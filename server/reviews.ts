// Reviews of AI Theatre: each user may leave one (1 to 5 stars, an optional comment and the name to
// show with it) and change or remove it at any time. Nothing a user writes is shown publicly until
// an admin publishes it; changing a published review sends it back to wait for an admin again.
// The public list shows only the name the person chose, never their email.

import { z } from 'zod'
import type { OwnReview, PublishedReviews } from '../shared/protocol'
import { AccountError } from './accounts'
import { newId, now, type Db } from './db'

export const REVIEW_STATUSES = ['pending', 'published', 'hidden'] as const
export type ReviewStatus = (typeof REVIEW_STATUSES)[number]

export const ReviewInput = z.object({
  rating: z.number().int().min(1, 'Choose from 1 to 5 stars.').max(5, 'Choose from 1 to 5 stars.'),
  comment: z.string().trim().max(1000, 'Keep the review under 1000 characters.').default(''),
  author: z.string().trim().max(60, 'Keep the name under 60 characters.').default(''),
})
export type ReviewInput = z.infer<typeof ReviewInput>

export type { OwnReview }
export type PublicReview = PublishedReviews['reviews'][number]

interface Row {
  id: string
  user_id: string
  rating: number | string
  comment: string
  author: string
  status: ReviewStatus
  created_at: string
  updated_at: string
  moderated_at: string | null
  moderated_by: string | null
}

const own = (row: Row): OwnReview => ({ rating: Number(row.rating), comment: row.comment, author: row.author, status: row.status, updatedAt: row.updated_at })

export async function reviewOf(db: Db, userId: string): Promise<OwnReview | null> {
  const row = await db.get<Row>('SELECT * FROM reviews WHERE user_id = ?', userId)
  return row ? own(row) : null
}

/** Writes the user's review (a new one, or a change to theirs). Needs a confirmed email, to keep out throwaway accounts. */
export async function saveReview(db: Db, user: { userId: string; emailVerified: boolean }, input: ReviewInput): Promise<OwnReview> {
  if (!user.emailVerified) throw new AccountError('Please confirm your email address first; we sent you a link.')
  const review = ReviewInput.parse(input)
  const at = now()
  // One statement for both cases, so two quick saves cannot make two reviews.
  await db.run(
    `INSERT INTO reviews (id, user_id, rating, comment, author, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET rating = excluded.rating, comment = excluded.comment, author = excluded.author,
       status = 'pending', updated_at = excluded.updated_at, moderated_at = NULL, moderated_by = NULL`,
    newId(), user.userId, review.rating, review.comment, review.author, at, at,
  )
  return (await reviewOf(db, user.userId))!
}

export async function deleteReview(db: Db, userId: string): Promise<void> {
  await db.run('DELETE FROM reviews WHERE user_id = ?', userId)
}

/** The published reviews, newest first, with their count and average. */
export async function publishedReviews(db: Db, limit = 20): Promise<PublishedReviews> {
  const summary = await db.get<{ n: number | string; average: number | string | null }>("SELECT COUNT(*) AS n, AVG(rating) AS average FROM reviews WHERE status = 'published'")
  const rows = await db.all<Row>(`SELECT * FROM reviews WHERE status = 'published' ORDER BY updated_at DESC LIMIT ${Math.max(1, Math.min(100, Math.floor(limit)))}`)
  const average = summary?.average === null || summary?.average === undefined ? null : Math.round(Number(summary.average) * 10) / 10
  return {
    count: Number(summary?.n ?? 0),
    average,
    reviews: rows.map((r) => ({ rating: Number(r.rating), comment: r.comment, author: r.author || 'An AI Theatre user', date: r.updated_at.slice(0, 10) })),
  }
}

// ── For admins ─────────────────────────────────────────────────────────────

export interface AdminReview extends OwnReview {
  id: string
  userId: string
  email: string
  createdAt: string
  moderatedAt: string | null
  moderatedBy: string | null
}

export async function reviewsForAdmin(db: Db, status: ReviewStatus | null, limit: number, offset: number): Promise<{ total: number; counts: Record<ReviewStatus, number>; reviews: AdminReview[] }> {
  const where = status ? 'WHERE r.status = ?' : ''
  const params = status ? [status] : []
  const rows = await db.all<Row & { email: string }>(
    `SELECT r.*, u.email FROM reviews r JOIN users u ON u.id = r.user_id ${where} ORDER BY r.updated_at DESC LIMIT ${limit} OFFSET ${offset}`,
    ...params,
  )
  const grouped = await db.all<{ status: ReviewStatus; n: number | string }>('SELECT status, COUNT(*) AS n FROM reviews GROUP BY status')
  const counts = Object.fromEntries(REVIEW_STATUSES.map((s) => [s, Number(grouped.find((g) => g.status === s)?.n ?? 0)])) as Record<ReviewStatus, number>
  return {
    total: status ? counts[status] : Object.values(counts).reduce((a, b) => a + b, 0),
    counts,
    reviews: rows.map((r) => ({ ...own(r), id: r.id, userId: r.user_id, email: r.email, createdAt: r.created_at, moderatedAt: r.moderated_at, moderatedBy: r.moderated_by })),
  }
}

/** Publishes or hides a review; returns it, or null if there is no such review. */
export async function moderateReview(db: Db, id: string, status: Exclude<ReviewStatus, 'pending'>, admin: string): Promise<AdminReview | null> {
  if (!(await db.run('UPDATE reviews SET status = ?, moderated_at = ?, moderated_by = ? WHERE id = ?', status, now(), admin, id))) return null
  const row = await db.get<Row & { email: string }>('SELECT r.*, u.email FROM reviews r JOIN users u ON u.id = r.user_id WHERE r.id = ?', id)
  return row ? { ...own(row), id: row.id, userId: row.user_id, email: row.email, createdAt: row.created_at, moderatedAt: row.moderated_at, moderatedBy: row.moderated_by } : null
}
