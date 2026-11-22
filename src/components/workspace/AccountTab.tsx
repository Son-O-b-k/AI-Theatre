import { Loader2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { AccountInfo } from '../../../shared/protocol'
import { api } from '../../api'
import { Button } from '../ui/Button'

/** The account itself: who is signed in, and deleting the account for good. */
export function AccountTab({ account }: { account: AccountInfo }) {
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await api.deleteAccount(typed)
      location.assign('/')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <div>
      <p className="text-sm text-dim">
        Signed in as <strong className="font-medium text-ink">{account.name}</strong>
        {account.pi && ' with Pi'}.
      </p>

      <div className="mt-6 rounded-xl border border-danger/30 p-4">
        <h3 className="font-medium">Delete account</h3>
        <p className="mt-1 text-sm text-dim">
          This removes your account, every lesson, recording and export, your AI keys, your brand and your share links. It can't be undone.
          {account.billing.plan !== 'free' && ' Time left on your plan is lost and not refunded.'} We keep only a record of past payments, with
          nothing that says who made them.
        </p>
        {!confirming ? (
          <Button size="sm" className="mt-4 text-danger" onClick={() => setConfirming(true)}>
            <Trash2 className="size-3.5" /> Delete account…
          </Button>
        ) : (
          <form
            className="mt-4 flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              remove()
            }}
          >
            <label className="text-sm text-dim" htmlFor="confirm-delete">
              Type <strong className="text-ink">DELETE</strong> to confirm
            </label>
            <input
              id="confirm-delete"
              autoFocus
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="h-8 w-32 rounded-lg border border-line-strong bg-raised px-2 text-sm tracking-wide outline-none focus:border-danger/60"
            />
            <Button type="submit" size="sm" className="bg-danger font-semibold text-white hover:bg-danger/85" disabled={busy || typed !== 'DELETE'}>
              {busy && <Loader2 className="size-3.5 animate-spin" />} Delete for good
            </Button>
            <Button size="sm" variant="ghost" onClick={() => (setConfirming(false), setTyped(''))}>
              Cancel
            </Button>
          </form>
        )}
        {error && <p className="mt-3 text-sm text-danger">{error}</p>}
      </div>
    </div>
  )
}
