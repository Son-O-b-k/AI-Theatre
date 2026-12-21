import { Heart, Loader2, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { LIBRARY_TOPIC_IDS, LIBRARY_TOPICS, type LibraryLesson, type LibraryTopic } from '../../shared/library'
import { api, ApiError } from '../api'
import { Logo } from '../components/Logo'
import { cx } from '../components/ui/cx'

const FORMAT_LABEL = { landscape: '16:9', portrait: '9:16', square: '1:1' } as const

/** The public lesson library at /library: lessons makers published, by topic, most liked first. */
export function Library() {
  const [topic, setTopic] = useState<LibraryTopic | undefined>(() => {
    const wanted = new URLSearchParams(location.search).get('topic')
    return LIBRARY_TOPIC_IDS.includes(wanted as LibraryTopic) ? (wanted as LibraryTopic) : undefined
  })
  const [sort, setSort] = useState<'popular' | 'new'>('popular')
  const [typed, setTyped] = useState('')
  const [q, setQ] = useState('')
  const [lessons, setLessons] = useState<LibraryLesson[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)
  const request = useRef(0)

  useEffect(() => {
    document.title = 'Lesson library · AI Theatre'
  }, [])

  // Search as you type, after a short pause.
  useEffect(() => {
    const timer = setTimeout(() => setQ(typed.trim()), 300)
    return () => clearTimeout(timer)
  }, [typed])

  const load = async (offset: number) => {
    const mine = ++request.current
    setLoading(true)
    try {
      const page = await api.library({ topic, q, sort, offset })
      if (mine !== request.current) return
      setLessons((before) => (offset === 0 ? page.lessons : [...before, ...page.lessons]))
      setTotal(page.total)
    } catch {
      if (mine === request.current) setNotice('The library could not be loaded. Check your connection and try again.')
    } finally {
      if (mine === request.current) setLoading(false)
    }
  }

  useEffect(() => {
    load(0)
    const url = new URL(location.href)
    if (topic) url.searchParams.set('topic', topic)
    else url.searchParams.delete('topic')
    history.replaceState(null, '', url)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic, q, sort])

  const like = async (lesson: LibraryLesson) => {
    setNotice(null)
    try {
      const updated = await api.like(lesson.id, !lesson.likedByMe)
      setLessons((all) => all.map((l) => (l.id === updated.id ? updated : l)))
    } catch (e) {
      setNotice(e instanceof ApiError && e.status === 401 ? 'sign-in' : e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-canvas/90 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <a href="/" aria-label="AI Theatre home">
            <Logo />
          </a>
          <span className="flex-1" />
          <a href="/app" className="rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-canvas hover:opacity-90">
            Make a lesson
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <h1 className="mt-8 font-serif text-[30px] font-medium tracking-tight sm:text-[42px]">Lesson library</h1>
        <p className="mt-2 max-w-2xl text-dim">Lessons people made with AI Theatre and chose to share. Watch any of them, no sign-in needed.</p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-raised px-3 sm:max-w-sm">
            <Search className="size-4 shrink-0 text-faint" />
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Search lessons"
              aria-label="Search the library"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </label>
          <div className="flex rounded-xl border border-line bg-raised p-0.5 text-sm" role="group" aria-label="Order">
            {(['popular', 'new'] as const).map((option) => (
              <button
                key={option}
                onClick={() => setSort(option)}
                aria-pressed={sort === option}
                className={cx('cursor-pointer rounded-[10px] px-3 py-1.5', sort === option ? 'bg-ink text-canvas' : 'text-dim hover:text-ink')}
              >
                {option === 'popular' ? 'Most liked' : 'Newest'}
              </button>
            ))}
          </div>
        </div>

        <nav className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" aria-label="Topics">
          {[undefined, ...LIBRARY_TOPIC_IDS].map((id) => (
            <button
              key={id ?? 'all'}
              onClick={() => setTopic(id)}
              aria-pressed={topic === id}
              className={cx(
                'shrink-0 cursor-pointer rounded-full border px-3 py-1 text-sm',
                topic === id ? 'border-ink bg-ink text-canvas' : 'border-line bg-raised text-dim hover:text-ink',
              )}
            >
              {id ? LIBRARY_TOPICS[id] : 'All topics'}
            </button>
          ))}
        </nav>

        {notice && (
          <p role="status" className="mt-4 rounded-xl border border-line bg-raised px-4 py-3 text-sm text-dim">
            {notice === 'sign-in' ? (
              <>
                <a href="/app" className="font-medium text-accent underline">
                  Sign in
                </a>{' '}
                to like lessons.
              </>
            ) : (
              notice
            )}
          </p>
        )}

        {!loading && lessons.length === 0 ? (
          <p className="mt-16 text-center text-dim">
            {q || topic ? 'No lessons match yet.' : 'No lessons yet.'}{' '}
            <a href="/app" className="font-medium text-accent underline">
              Make one and publish it
            </a>
            .
          </p>
        ) : (
          <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {lessons.map((lesson) => (
              <LessonCard key={lesson.id} lesson={lesson} onLike={() => like(lesson)} />
            ))}
          </ul>
        )}

        <div className="mt-8 flex justify-center">
          {loading ? (
            <Loader2 className="size-5 animate-spin text-faint" />
          ) : (
            lessons.length < total && (
              <button onClick={() => load(lessons.length)} className="cursor-pointer rounded-xl border border-line bg-raised px-4 py-2 text-sm hover:bg-ink/5">
                Show more
              </button>
            )
          )}
        </div>
      </main>
    </div>
  )
}

function LessonCard({ lesson, onLike }: { lesson: LibraryLesson; onLike(): void }) {
  return (
    <li className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-raised">
      <a href={`/s/${lesson.id}`} className="relative flex aspect-video flex-col justify-between bg-board p-4 text-chalk">
        <span className="text-xs tracking-wide uppercase opacity-70">{LIBRARY_TOPICS[lesson.topic]}</span>
        <span className="line-clamp-3 font-serif text-xl leading-snug text-balance group-hover:underline">{lesson.title}</span>
        <span className="flex gap-2 text-xs opacity-70">
          <span>
            {lesson.chapters} chapter{lesson.chapters === 1 ? '' : 's'}
          </span>
          <span>·</span>
          <span>{FORMAT_LABEL[lesson.format]}</span>
          {lesson.language !== 'English' && (
            <>
              <span>·</span>
              <span>{lesson.language}</span>
            </>
          )}
        </span>
      </a>
      <div className="flex items-center gap-2 px-4 py-3">
        <span className="min-w-0 flex-1 truncate text-sm text-dim">{lesson.author}</span>
        <button
          onClick={onLike}
          aria-pressed={lesson.likedByMe}
          aria-label={lesson.likedByMe ? 'Unlike' : 'Like'}
          className="flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-sm text-dim hover:bg-ink/5 hover:text-ink"
        >
          <Heart className={cx('size-4', lesson.likedByMe && 'fill-danger text-danger')} /> {lesson.likes}
        </button>
      </div>
    </li>
  )
}
