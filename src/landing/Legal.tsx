import { useEffect, useState, type ReactNode } from 'react'
import type { LegalDocument, LegalKind } from '../../shared/protocol'
import { Logo } from '../components/Logo'
import { useSupportEmail } from '../hooks/useSupportEmail'

/**
 * The privacy policy and terms, at /privacy and /terms (?lang=fr for a translation). The text comes
 * from the server, where admins edit it, and is drawn as React elements: nothing in it can run.
 */
export function Legal({ kind }: { kind: LegalKind }) {
  const support = useSupportEmail()
  const [doc, setDoc] = useState<LegalDocument | null>(null)
  const [failed, setFailed] = useState(false)
  const [lang, setLang] = useState(() => new URLSearchParams(location.search).get('lang') ?? navigator.language)

  useEffect(() => {
    fetch(`/api/legal/${kind}?lang=${encodeURIComponent(lang)}`)
      .then((response) => (response.ok ? (response.json() as Promise<LegalDocument>) : Promise.reject(new Error(String(response.status)))))
      .then((loaded) => {
        setDoc(loaded)
        document.title = `${loaded.title} · AI Theatre`
        document.documentElement.lang = loaded.lang
      })
      .catch(() => setFailed(true))
  }, [kind, lang])

  const choose = (next: string) => {
    const url = new URL(location.href)
    url.searchParams.set('lang', next)
    history.replaceState(null, '', url)
    setLang(next)
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-4 px-4 py-6">
        <a href="/">
          <Logo />
        </a>
        {doc && doc.languages.length > 1 && (
          <label className="flex items-center gap-2 text-sm text-dim">
            <span>Language</span>
            <select className="rounded-md border border-line bg-raised px-2 py-1 text-ink" value={doc.lang} onChange={(e) => choose(e.target.value)}>
              {doc.languages.map((code) => (
                <option key={code} value={code}>
                  {languageName(code)}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      <main className="mx-auto max-w-3xl px-4 pb-20">
        {failed ? (
          <p className="text-dim">This page could not be loaded. Please try again in a moment.</p>
        ) : !doc ? (
          <p className="text-dim">Loading…</p>
        ) : (
          <>
            <h1 className="font-serif text-4xl font-medium tracking-tight">{doc.title}</h1>
            {doc.updatedAt && <p className="mt-2 text-sm text-dim">Last updated {new Date(doc.updatedAt).toLocaleDateString(doc.lang, { dateStyle: 'long' })}</p>}
            <div className="mt-6 text-[15px] leading-relaxed text-dim [&_strong]:text-ink">{renderBlocks(doc.body)}</div>
          </>
        )}
        <nav className="mt-16 flex gap-6 border-t border-line pt-6 text-sm text-faint">
          <a href="/" className="hover:text-ink">
            AI Theatre
          </a>
          <a href="/privacy" className="hover:text-ink" aria-current={kind === 'privacy' ? 'page' : undefined}>
            Privacy
          </a>
          <a href="/terms" className="hover:text-ink" aria-current={kind === 'terms' ? 'page' : undefined}>
            Terms
          </a>
          {support && (
            <a href={`mailto:${support}`} className="hover:text-ink">
              Contact
            </a>
          )}
        </nav>
      </main>
    </div>
  )
}

function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

/** Blocks are separated by blank lines: "## Heading", a list of "- " lines, or a paragraph. */
function renderBlocks(text: string): ReactNode[] {
  return text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block, i) => {
      if (block.startsWith('## ')) {
        return (
          <h2 key={i} className="mt-10 mb-3 font-serif text-2xl font-medium text-ink">
            {inline(block.slice(3))}
          </h2>
        )
      }
      const lines = block.split('\n')
      if (lines.every((line) => /^\s*-\s+/.test(line))) {
        return (
          <ul key={i} className="my-3 list-disc space-y-2 pl-5">
            {lines.map((line, j) => (
              <li key={j}>{inline(line.replace(/^\s*-\s+/, ''))}</li>
            ))}
          </ul>
        )
      }
      return (
        <p key={i} className="my-3">
          {inline(lines.join(' '))}
        </p>
      )
    })
}

/** **bold**, [text](https://… or mailto:…), and email addresses as links. Anything else is text. */
function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = []
  const pattern = /\*\*(.+?)\*\*|\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)|([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push(text.slice(last, match.index))
    const key = parts.length
    if (match[1] !== undefined) parts.push(<strong key={key}>{match[1]}</strong>)
    else if (match[2] !== undefined)
      parts.push(
        <a key={key} className="text-accent underline" href={match[3]} rel="noopener noreferrer">
          {match[2]}
        </a>,
      )
    else
      parts.push(
        <a key={key} className="text-accent underline" href={`mailto:${match[4]}`}>
          {match[4]}
        </a>,
      )
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}
