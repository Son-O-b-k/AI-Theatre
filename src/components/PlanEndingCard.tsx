import { CalendarClock, X } from 'lucide-react'
import { useState } from 'react'
import type { BillingSummary } from '../../shared/protocol'
import { planEnding } from '../planEnding'
import { Button } from './ui/Button'

const DISMISSED = 'ai-theatre:plan-ending-dismissed'

/** In the corner when a plan paid in Pi is about to end or just has (src/planEnding.ts). */
export function PlanEndingCard({ billing, onRenew }: { billing: BillingSummary; onRenew(): void }) {
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED))
  const ending = planEnding(billing)
  if (!ending || ending.key === dismissed) return null
  const dismiss = () => {
    localStorage.setItem(DISMISSED, ending.key)
    setDismissed(ending.key)
  }
  return (
    <div
      role="status"
      className="fixed right-5 bottom-5 z-40 flex max-w-md items-start gap-3 rounded-xl border border-line bg-raised p-3.5 shadow-xl shadow-ink/15 max-sm:inset-x-3 max-sm:bottom-3"
    >
      <CalendarClock className="mt-0.5 size-4 shrink-0 text-accent" />
      <div className="flex-1">
        <p className="text-[13px] leading-relaxed">{ending.message}</p>
        <Button
          variant="primary"
          size="sm"
          className="mt-2"
          onClick={() => {
            dismiss()
            onRenew()
          }}
        >
          See plans
        </Button>
      </div>
      <Button variant="ghost" size="icon-sm" onClick={dismiss} aria-label="Dismiss">
        <X className="size-3.5" />
      </Button>
    </div>
  )
}
