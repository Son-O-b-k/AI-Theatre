import { Loader2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CREDIT_PACKS, PACK_IDS, type PiPurchase } from '../../shared/packs'
import { CREDITS_EXPLAINED, LESSON_TOKENS, PLAN_ORDER, PLANS, type Interval } from '../../shared/plans'
import type { BillingSummary } from '../../shared/protocol'
import { payWithPi } from '../pi'
import { UsageBar } from './BillingDialog'
import { Button } from './ui/Button'
import { cx } from './ui/cx'

interface Props {
  billing: BillingSummary
  /** Only the workspace owner buys the plan. */
  canManage: boolean
  onChanged(): void
  onClose(): void
}

const SELLABLE = ['creator', 'pro'] as const
const formatDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '')

/**
 * Plans paid in Pi at a fixed price: a payment adds a month or a year, with no renewals. Paying for
 * the same plan again adds time; a higher plan starts now and keeps the value of the days left.
 */
export function PiBillingDialog({ billing, canManage, onChanged, onClose }: Props) {
  const subscription = billing.subscription
  const paidUntil = billing.plan !== 'free' ? (subscription?.currentPeriodEnd ?? null) : null
  const [interval, setBillingInterval] = useState<Interval>('month')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  /** Pays for a plan or a pack; `busy` marks the button that was pressed. */
  const pay = async (purchase: PiPurchase) => {
    setBusy('pack' in purchase ? purchase.pack : purchase.plan)
    setError(null)
    setNotice(null)
    try {
      const result = await payWithPi(purchase)
      if (result) {
        setNotice(
          'pack' in purchase
            ? `Thank you! You have ${Math.round(result.extraTokens / LESSON_TOKENS)} extra lesson credits.`
            : `Thank you! ${PLANS[result.plan].name} is yours until ${formatDate(result.subscription?.currentPeriodEnd ?? null)}.`,
        )
        onChanged()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const lower = (id: (typeof SELLABLE)[number]) => billing.plan !== 'free' && PLAN_ORDER.indexOf(id) < PLAN_ORDER.indexOf(billing.plan)

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-ink/30 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Plan"
        className="w-full max-w-2xl rounded-2xl border border-line bg-panel p-6 shadow-2xl shadow-ink/20"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-serif text-2xl font-medium tracking-tight">Your plan</h2>
            <p className="mt-1 text-sm text-dim">
              You are on <strong className="font-semibold text-ink">{PLANS[billing.plan].name}</strong>
              {paidUntil && <> · paid until {formatDate(paidUntil)}</>}
            </p>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close">
            <X className="size-4" />
          </Button>
        </div>

        <UsageBar
          used={billing.tokensUsed / LESSON_TOKENS}
          allowance={billing.tokenAllowance / LESSON_TOKENS}
          extra={billing.extraTokens / LESSON_TOKENS}
          className="mt-5"
        />
        <p className="mt-2 text-xs leading-relaxed text-faint">{CREDITS_EXPLAINED}</p>
        {billing.testLimits && (
          <p className="mt-3 rounded-lg bg-accent/10 px-3 py-2 text-xs leading-relaxed text-dim">
            <strong className="font-semibold text-ink">This is the test version</strong>, paid in test Pi, so it has lower limits than the plans below:
            {billing.testLimits.lessons !== null && <> at most {billing.testLimits.lessons} lesson credits a month on any plan</>}
            {billing.testLimits.lessons !== null && billing.testLimits.exportChapters !== null && ', and'}
            {billing.testLimits.exportChapters !== null && <> videos of the first {billing.testLimits.exportChapters === 1 ? 'chapter' : `${billing.testLimits.exportChapters} chapters`} only</>}
            .
          </p>
        )}

        <div className="mt-6 flex items-center justify-between gap-4">
          <h3 className="font-medium">Pay with Pi</h3>
          <div className="flex rounded-lg border border-line bg-raised p-0.5 text-[13px]">
            {(['month', 'year'] as const).map((option) => (
              <button
                key={option}
                onClick={() => setBillingInterval(option)}
                className={cx('cursor-pointer rounded-md px-3 py-1 transition', interval === option ? 'bg-ink text-canvas' : 'text-dim hover:text-ink')}
              >
                {option === 'month' ? 'One month' : 'One year · 2 months free'}
              </button>
            ))}
          </div>
        </div>

        {!canManage && <p className="mt-3 rounded-lg bg-tint px-3 py-2 text-sm text-dim">Only the owner of this workspace can buy its plan.</p>}

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {SELLABLE.map((id) => {
            const plan = PLANS[id]
            const current = billing.plan === id
            return (
              <div key={id} className={cx('rounded-xl border p-4', current ? 'border-ink bg-raised' : 'border-line bg-raised/60')}>
                <div className="flex items-baseline justify-between">
                  <span className="font-serif text-lg font-medium">{plan.name}</span>
                  <span>
                    <span className="font-serif text-2xl font-medium">{plan.piPrice![interval]} π</span>
                    <span className="text-xs text-dim">/{interval}</span>
                  </span>
                </div>
                <p className="mt-1 text-sm text-dim">{plan.features.slice(1).join(' · ')}</p>
                <Button
                  variant={current ? 'secondary' : 'primary'}
                  className="mt-4 w-full justify-center"
                  disabled={busy !== null || !canManage || lower(id)}
                  title={lower(id) ? `Available after ${PLANS[billing.plan].name} ends` : undefined}
                  onClick={() => pay({ plan: id, interval })}
                >
                  {busy === id && <Loader2 className="size-4 animate-spin" />}
                  {current ? `Add ${interval === 'month' ? 'a month' : 'a year'}` : `Pay ${plan.piPrice![interval]} π`}
                </Button>
              </div>
            )
          })}
        </div>

        <div className="mt-6">
          <h3 className="font-medium">More lesson credits</h3>
          <p className="mt-1 text-xs leading-relaxed text-dim">
            On any plan, paid once. They're kept until you use them, and used only after your plan's credits for the month.
            {billing.testLimits?.lessons != null && <> On this test version a pack adds at most {billing.testLimits.lessons}.</>}
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {PACK_IDS.map((id) => {
              const pack = CREDIT_PACKS[id]
              return (
                <Button
                  key={id}
                  variant="secondary"
                  className="h-auto flex-col gap-0.5 py-2.5"
                  disabled={busy !== null || !canManage}
                  onClick={() => pay({ pack: id })}
                >
                  {busy === id ? <Loader2 className="size-4 animate-spin" /> : <span className="font-semibold">{pack.lessons} credits</span>}
                  <span className="text-xs text-dim">{pack.piPrice} π</span>
                </Button>
              )
            })}
          </div>
        </div>

        {notice && <p className="mt-4 text-sm text-emerald-700">{notice}</p>}
        {error && (
          <p role="alert" className="mt-4 text-sm text-danger">
            {error}
          </p>
        )}

        <p className="mt-6 border-t border-line pt-4 text-xs text-faint">
          Paid once in Pi, no automatic renewals. Moving up to Pro keeps the value of the days you have left. Lessons are made only with
          the credits of your plan: there is nothing else to pay.
        </p>
      </div>
    </div>
  )
}
