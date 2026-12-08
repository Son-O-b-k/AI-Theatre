import { Loader2, Star } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import type { AccountInfo, DeletionPreview, OwnReview } from '../../shared/protocol'
import { api } from '../api'
import { Button } from './ui/Button'
import { cx } from './ui/cx'
import { Dialog } from './ui/Dialog'

export type AccountTab = 'review' | 'delete'

const TABS: { id: AccountTab; label: string }[] = [
  { id: 'review', label: 'Your review' },
  { id: 'delete', label: 'Delete account' },
]

interface Props {
  account: AccountInfo
  initialTab?: AccountTab
  onResendVerification(): void
  onClose(): void
}

/** The person's own account: their review of AI Theatre, and deleting the account. */
export function AccountDialog({ account, initialTab = 'review', onResendVerification, onClose }: Props) {
  const [tab, setTab] = useState<AccountTab>(initialTab)
  return (
    <Dialog title="Account" onClose={onClose}>
      <p className="-mt-2 mb-4 truncate text-sm text-dim">{account.name}</p>
      <div className="mb-5 flex gap-1 border-b border-line">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cx(
              '-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm transition',
              t.id === tab ? 'border-ink font-medium text-ink' : 'border-transparent text-dim hover:text-ink',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'review' ? <ReviewTab account={account} onResendVerification={onResendVerification} /> : <DeleteTab account={account} />}
    </Dialog>
  )
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const field = 'w-full rounded-lg border border-line-strong bg-raised px-3 py-2 text-sm outline-none focus:border-ink/50'

const STATUS: Record<OwnReview['status'], string> = {
  pending: 'Waiting to be checked before it is shown on the site.',
  published: 'Shown on the site. Thank you!',
  hidden: 'Not shown on the site.',
}

function ReviewTab({ account, onResendVerification }: Pick<Props, 'account' | 'onResendVerification'>) {
  const [saved, setSaved] = useState<OwnReview | null | undefined>(undefined)
  const [rating, setRating] = useState(0)
  const [hover, setHover] = useState(0)
  const [comment, setComment] = useState('')
  const [author, setAuthor] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const show = (review: OwnReview | null) => {
    setSaved(review)
    setRating(review?.rating ?? 0)
    setComment(review?.comment ?? '')
    setAuthor(review?.author ?? '')
  }

  useEffect(() => {
    api.myReview().then(show, (e) => setError(message(e)))
  }, [])

  const act = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (rating) act(async () => show(await api.saveReview({ rating, comment, author })))
  }

  if (saved === undefined) return error ? <p className="text-sm text-danger">{error}</p> : <Loader2 className="mx-auto my-6 size-5 animate-spin text-faint" />

  if (!account.emailVerified) {
    return (
      <p className="text-sm text-dim">
        Confirm your email address to leave a review.{' '}
        <button onClick={onResendVerification} className="cursor-pointer font-medium text-accent hover:underline">
          Send the link again
        </button>
      </p>
    )
  }

  const changed = !saved || saved.rating !== rating || saved.comment !== comment.trim() || saved.author !== author.trim()
  const shown = hover || rating

  return (
    <form onSubmit={submit}>
      <p className="text-sm text-dim">How is AI Theatre working for you? Reviews are checked before they appear on the site.</p>
      <div className="mt-4 flex gap-1" role="radiogroup" aria-label="Rating" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} ${n === 1 ? 'star' : 'stars'}`}
            onMouseEnter={() => setHover(n)}
            onClick={() => setRating(n)}
            className="cursor-pointer rounded-md p-0.5 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <Star className={cx('size-7 transition', n <= shown ? 'fill-accent text-accent' : 'text-line-strong')} strokeWidth={1.5} />
          </button>
        ))}
      </div>
      <label className="mt-4 block">
        <span className="text-sm font-medium">What you think</span>
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={4} placeholder="What helped, and what could be better?" className={cx(field, 'mt-1.5 resize-none')} />
      </label>
      <label className="mt-3 block">
        <span className="text-sm font-medium">Name to show</span>
        <input value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={60} placeholder="e.g. Ada, science teacher" className={cx(field, 'mt-1.5')} />
        <span className="mt-1 block text-xs text-faint">Your email is never shown. Leave this empty to appear as “An AI Theatre user”.</span>
      </label>
      {saved && <p className="mt-4 text-xs text-dim">{STATUS[saved.status]}</p>}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="mt-5 flex items-center gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={busy || !rating || !changed}>
          {busy && <Loader2 className="size-3.5 animate-spin" />}
          {saved ? 'Update review' : 'Send review'}
        </Button>
        {saved && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => confirm('Remove your review?') && act(async () => (await api.deleteReview(), show(null)))}>
            Remove
          </Button>
        )}
      </div>
    </form>
  )
}

function DeleteTab({ account }: { account: AccountInfo }) {
  const [preview, setPreview] = useState<DeletionPreview | null>(null)
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.deletionPreview().then(setPreview, (e) => setError(message(e)))
  }, [])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!preview) return
    setBusy(true)
    setError(null)
    try {
      await api.deleteAccount(preview.confirmWith === 'password' ? { password: secret } : { text: secret })
      location.assign('/')
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }

  if (!preview) return error ? <p className="text-sm text-danger">{error}</p> : <Loader2 className="mx-auto my-6 size-5 animate-spin text-faint" />

  if (!preview.allowed) {
    return (
      <div>
        <p className="text-sm font-medium">Your account can’t be deleted yet.</p>
        <p className="mt-1 text-sm text-dim">{preview.reason}</p>
      </div>
    )
  }

  return (
    <form onSubmit={submit}>
      <p className="text-sm text-dim">This deletes your account for good. It can’t be undone.</p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-dim">
        {preview.workspaces.map((w) => (
          <li key={w.id}>
            The workspace <span className="text-ink">{w.name}</span> is deleted, with all its lessons, exports and share links.
          </li>
        ))}
        {preview.leaves.map((w) => (
          <li key={w.id}>
            You leave <span className="text-ink">{w.name}</span>; its lessons stay with the team.
          </li>
        ))}
        <li>Your review, if you left one, is removed.</li>
        <li>We keep only a record of past payments, with nothing that says who made them.</li>
      </ul>
      {account.billing.subscription && account.billing.plan !== 'free' && (
        <p className="mt-3 text-sm text-dim">Any time left on your cancelled plan ends now and is not refunded.</p>
      )}
      <label className="mt-5 block">
        <span className="text-sm font-medium">{preview.confirmWith === 'password' ? 'Your password, to confirm' : `Type ${preview.confirmText} to confirm`}</span>
        <input
          type={preview.confirmWith === 'password' ? 'password' : 'text'}
          autoComplete={preview.confirmWith === 'password' ? 'current-password' : 'off'}
          required
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          className={cx(field, 'mt-1.5')}
        />
      </label>
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" variant="danger" size="sm" disabled={busy || !secret} className="mt-5">
        {busy && <Loader2 className="size-3.5 animate-spin" />}
        Delete my account
      </Button>
    </form>
  )
}
