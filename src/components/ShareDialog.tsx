import { ExternalLink, Library, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { LIBRARY_TOPIC_IDS, LIBRARY_TOPICS, type LibraryListing, type LibraryTopic } from '../../shared/library'
import type { Share } from '../../shared/protocol'
import { api } from '../api'
import type { Format } from '../scene/schema'
import { Button } from './ui/Button'
import { CopyField, Dialog } from './ui/Dialog'

interface Props {
  projectId: string
  /** The lesson's shape, so the embed code makes a frame that fits it. */
  format: Format
  /** Sharing is on every plan; `allowed` stays for a plan that might leave it out, when the dialog offers the plans. */
  allowed: boolean
  /** The name offered for the library, before the maker types their own. */
  defaultAuthor?: string
  onSeePlans(): void
  onClose(): void
}

/** Embed frames: the stage at a comfortable size, plus the viewer's control bar. */
const EMBED_SIZE: Record<Format, { width: number; height: number }> = {
  landscape: { width: 800, height: 510 },
  portrait: { width: 405, height: 770 },
  square: { width: 600, height: 650 },
}

export function ShareDialog({ projectId, format, allowed, defaultAuthor = '', onSeePlans, onClose }: Props) {
  const [share, setShare] = useState<Share | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.shareFor(projectId).then(setShare, (e) => setError(e.message))
  }, [projectId])

  const act = async (action: () => Promise<Share | null>) => {
    setBusy(true)
    setError(null)
    try {
      setShare(await action())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const link = share ? `${location.origin}/s/${share.id}` : ''
  const embed = share
    ? `<iframe src="${location.origin}/embed/${share.id}" width="${EMBED_SIZE[format].width}" height="${EMBED_SIZE[format].height}" style="border:0;max-width:100%" allow="fullscreen" title="Lesson"></iframe>`
    : ''

  return (
    <Dialog title="Share this lesson" onClose={onClose}>
      {!allowed ? (
        <div>
          <p className="text-sm text-dim">Share links and website embeds are part of the Creator plan and up.</p>
          <Button variant="primary" size="sm" className="mt-4" onClick={onSeePlans}>
            See plans
          </Button>
        </div>
      ) : share === undefined ? (
        <Loader2 className="mx-auto my-6 size-5 animate-spin text-faint" />
      ) : share === null ? (
        <div>
          <p className="text-sm text-dim">Anyone with the link can watch the lesson. They cannot see your prompts or edit anything.</p>
          <Button variant="primary" size="sm" className="mt-4" disabled={busy} onClick={() => act(() => api.share(projectId))}>
            {busy && <Loader2 className="size-3.5 animate-spin" />} Create a link
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <CopyField label="Link" value={link} />
          <CopyField label="Embed on a website" value={embed} multiline />
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <a href={link} target="_blank" rel="noreferrer">
              <Button variant="secondary" size="sm">
                <ExternalLink className="size-3.5" /> Open
              </Button>
            </a>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => act(async () => (await api.revokeShare(share.id), null))}>
              Stop sharing
            </Button>
            <span className="ml-auto text-xs text-faint">Edits show up on the link straight away.</span>
          </div>
        </div>
      )}
      {allowed && share !== undefined && <LibrarySection key={share?.id ?? 'none'} projectId={projectId} defaultAuthor={defaultAuthor} onShared={() => api.shareFor(projectId).then(setShare)} />}
      {error && <p className="mt-3 text-sm text-danger">{error}</p>}
    </Dialog>
  )
}

/** Publishing to the public library: a topic and the name to show; listed straight away. */
function LibrarySection({ projectId, defaultAuthor, onShared }: { projectId: string; defaultAuthor: string; onShared(): void }) {
  const [listing, setListing] = useState<LibraryListing | null | undefined>(undefined)
  const [topic, setTopic] = useState<LibraryTopic | ''>('')
  const [author, setAuthor] = useState(defaultAuthor)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.libraryListing(projectId).then((found) => {
      setListing(found)
      if (found) (setTopic(found.topic), setAuthor(found.author))
    }, () => setListing(null))
  }, [projectId])

  const run = async (action: () => Promise<LibraryListing | null>) => {
    setBusy(true)
    setError(null)
    try {
      setListing(await action())
      onShared()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (listing === undefined) return null
  return (
    <section className="mt-6 border-t border-line pt-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Library className="size-4 text-accent" /> Lesson library
      </h3>
      <p className="mt-1 text-sm text-dim">
        {listing
          ? listing.hidden
            ? 'This lesson is hidden from the library while it is looked at, after viewers reported it.'
            : 'This lesson is in the library, where anyone can find, watch and like it.'
          : 'Publish it so anyone can find it in the library. It is listed straight away, with the name you choose.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <select
          value={topic}
          onChange={(e) => setTopic(e.target.value as LibraryTopic)}
          aria-label="Topic"
          className="h-8 rounded-lg border border-line bg-raised px-2 text-sm"
        >
          <option value="" disabled>
            Choose a topic
          </option>
          {LIBRARY_TOPIC_IDS.map((id) => (
            <option key={id} value={id}>
              {LIBRARY_TOPICS[id]}
            </option>
          ))}
        </select>
        <input
          value={author}
          onChange={(e) => setAuthor(e.target.value)}
          maxLength={40}
          placeholder="Your name (optional)"
          aria-label="Name to show"
          className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-raised px-2 text-sm"
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" disabled={busy || !topic} onClick={() => run(() => api.publishToLibrary(projectId, topic as LibraryTopic, author))}>
          {busy && <Loader2 className="size-3.5 animate-spin" />} {listing ? 'Save' : 'Publish to the library'}
        </Button>
        {listing && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(async () => (await api.unpublishFromLibrary(listing.id), null))}>
            Unpublish
          </Button>
        )}
        <a href="/library" className="ml-auto text-xs text-faint hover:text-ink">
          See the library
        </a>
      </div>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </section>
  )
}
