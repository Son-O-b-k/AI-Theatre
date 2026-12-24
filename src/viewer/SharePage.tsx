import { Flag, Heart } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { LIBRARY_TOPICS, type LibraryLesson } from '../../shared/library'
import type { ViewerLesson } from '../../shared/protocol'
import { api, ApiError } from '../api'
import { cx } from '../components/ui/cx'
import { Logo } from '../components/Logo'
import { mountViewer } from './viewer'

/** A random id for this browser, so a learner's answers count once. Nothing else about them is sent. */
function learnerId(): string {
  const key = 'atv-learner'
  try {
    const known = localStorage.getItem(key)
    if (known) return known
    const made = crypto.randomUUID()
    localStorage.setItem(key, made)
    return made
  } catch {
    return crypto.randomUUID()
  }
}

/** A shared lesson: /s/<id> with a header and footer, or /embed/<id> as just the player. */
export function SharePage({ id, embed }: { id: string; embed: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const [lesson, setLesson] = useState<ViewerLesson | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch(`/api/shares/${encodeURIComponent(id)}/lesson`)
      .then(async (response) => {
        const body = await response.json()
        if (!response.ok) throw new Error(body.error ?? 'This lesson could not be loaded.')
        setLesson(body)
        document.title = `${body.title} · AI Theatre`
      })
      .catch((e) => setError(e.message))
  }, [id])

  useEffect(() => {
    if (!lesson || !host.current) return
    const viewer = mountViewer(host.current, lesson, {
      // Answers are counted for the teacher, once per browser; a failed send doesn't stop the lesson.
      onAnswer: (chapterId, questionId, choice) => api.answer(id, { chapterId, questionId, choice, learner: learnerId() }).catch(() => {}),
    })
    return () => viewer.destroy()
  }, [lesson])

  if (embed) {
    return (
      <div className="grid h-full place-items-center bg-board text-chalk">
        {error ? <p className="p-6 text-center text-sm opacity-80">{error}</p> : <div ref={host} className="w-full" />}
      </div>
    )
  }

  return (
    <div className="min-h-full">
      <header className="mx-auto flex h-16 max-w-5xl items-center px-4 sm:px-6">
        {lesson?.brand?.logo ? <img src={lesson.brand.logo} alt="" className="h-9 max-w-48 object-contain" /> : <Logo />}
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
        {error ? (
          <p className="mt-16 text-center text-dim">{error}</p>
        ) : (
          <>
            <h1 className="mt-4 mb-6 font-serif text-3xl font-medium tracking-tight text-balance sm:text-4xl">{lesson?.title}</h1>
            <div ref={host} className="shadow-2xl shadow-ink/20" />
            {lesson && <LibraryBar id={id} />}
          </>
        )}
      </main>
      <footer className="border-t border-line py-8 text-center text-sm text-dim">
        Made with <a href="/" className="font-medium text-ink underline decoration-ink/25 underline-offset-4">AI Theatre</a>: ask a
        question, get a lesson that draws itself.{' '}
        <a href="/library" className="font-medium text-ink underline decoration-ink/25 underline-offset-4">
          More lessons
        </a>
      </footer>
    </div>
  )
}

/** Under a lesson that is in the library: who made it, likes, and reporting it. */
function LibraryBar({ id }: { id: string }) {
  const [entry, setEntry] = useState<LibraryLesson | null>(null)
  const [reporting, setReporting] = useState(false)
  const [reason, setReason] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    api.libraryLesson(id).then(setEntry, () => setEntry(null))
  }, [id])

  if (!entry) return null
  const failed = (e: unknown) =>
    setNotice(e instanceof ApiError && e.status === 401 ? 'sign-in' : e instanceof Error ? e.message : String(e))
  const like = () => api.like(entry.id, !entry.likedByMe).then(setEntry, failed)
  const report = () =>
    api.reportLesson(entry.id, reason).then(() => {
      setReporting(false)
      setNotice('Thank you. We will look at it.')
    }, failed)

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-dim">
        <span>
          By <span className="font-medium text-ink">{entry.author}</span> ·{' '}
          <a href={`/library?topic=${entry.topic}`} className="hover:text-ink hover:underline">
            {LIBRARY_TOPICS[entry.topic]}
          </a>
        </span>
        <span className="flex-1" />
        <button
          onClick={like}
          aria-pressed={entry.likedByMe}
          className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-1.5 hover:text-ink"
        >
          <Heart className={cx('size-4', entry.likedByMe && 'fill-danger text-danger')} /> {entry.likes} {entry.likedByMe ? 'Liked' : 'Like'}
        </button>
        <button onClick={() => setReporting((open) => !open)} className="flex cursor-pointer items-center gap-1 text-xs text-faint hover:text-ink">
          <Flag className="size-3.5" /> Report
        </button>
      </div>
      {reporting && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            placeholder="What is wrong with it? (optional)"
            aria-label="Why you are reporting this lesson"
            className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-raised px-3 text-sm"
          />
          <button onClick={report} className="h-9 cursor-pointer rounded-lg bg-ink px-3 text-sm font-medium text-canvas hover:opacity-90">
            Send report
          </button>
        </div>
      )}
      {notice && (
        <p role="status" className="mt-3 text-sm text-dim">
          {notice === 'sign-in' ? (
            <>
              <a href="/app" className="font-medium text-accent underline">
                Sign in
              </a>{' '}
              to like or report lessons.
            </>
          ) : (
            notice
          )}
        </p>
      )}
    </div>
  )
}
