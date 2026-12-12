import { Download, Loader2 } from 'lucide-react'
import { useState } from 'react'
import type { ExportStatus } from '../../shared/protocol'
import { api } from '../api'
import { inPiBrowser, openInSystemBrowser } from '../pi'
import { Button } from './ui/Button'

/**
 * Saves a finished export. Pi Browser cannot save files, so there it opens a short-lived link in the
 * phone's own browser, which downloads it.
 */
export function DownloadButton({ job, onDone }: { job: ExportStatus; onDone?(): void }) {
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!inPiBrowser())
    return (
      <a href={`/api/exports/${job.id}/file`} download onClick={onDone} className="inline-block">
        <Button variant="primary" size="sm">
          <Download className="size-3.5" /> Download
        </Button>
      </a>
    )

  const open = async () => {
    setOpening(true)
    setError(null)
    try {
      await openInSystemBrowser((await api.exportLink(job.id)).url)
      onDone?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the download.')
    } finally {
      setOpening(false)
    }
  }
  return (
    <span className="inline-flex flex-col gap-1">
      <Button variant="primary" size="sm" onClick={open} disabled={opening}>
        {opening ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />} Download
      </Button>
      <span className="text-xs text-faint">{error ?? 'Opens in your phone’s browser to save it.'}</span>
    </span>
  )
}
